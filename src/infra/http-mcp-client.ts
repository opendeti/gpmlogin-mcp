import { DEFAULT_REQUEST_TIMEOUT_MS } from "../config/constants.js";
import { GpmError } from "../domain/errors.js";
import type { GpmServerInfo, UpstreamCallResult, UpstreamToolDescriptor } from "../domain/types.js";
import { MCP_PROTOCOL_VERSION, PACKAGE_VERSION, SERVER_NAME } from "../version.js";
import type { Logger } from "./logger.js";

interface JsonRpcResponse {
  readonly jsonrpc?: string;
  readonly id?: number | string | null;
  readonly result?: Record<string, unknown>;
  readonly error?: {
    readonly code: number;
    readonly message: string;
    readonly data?: unknown;
  };
}

export interface GpmHttpMcpClientOptions {
  readonly url: string;
  readonly token?: string;
  readonly defaultTimeoutMs?: number;
  readonly logger: Logger;
  readonly fetchImpl?: typeof fetch;
}

function parseSseJsonRpc(bodyText: string): JsonRpcResponse | null {
  const lines = bodyText.split(/\r?\n/);
  const dataChunks: string[] = [];
  let lastParsed: JsonRpcResponse | null = null;

  const flush = (): void => {
    if (dataChunks.length === 0) return;
    const joined = dataChunks.join("\n").trim();
    dataChunks.length = 0;
    if (!joined) return;
    try {
      const candidate = JSON.parse(joined) as JsonRpcResponse;
      if (candidate && typeof candidate === "object" && ("result" in candidate || "error" in candidate)) {
        lastParsed = candidate;
      }
    } catch {
      // Ignore non-JSON SSE events (pings, comments, etc.).
    }
  };

  for (const line of lines) {
    if (line.trim() === "") {
      flush();
      continue;
    }
    if (line.startsWith("data:")) {
      dataChunks.push(line.slice(5).trimStart());
    }
  }
  flush();
  return lastParsed;
}

function parseToolResultPayload(result: Record<string, unknown>): UpstreamCallResult {
  const isError = result.isError === true;
  const content = Array.isArray(result.content) ? result.content : [];
  const textParts: string[] = [];
  for (const block of content) {
    if (block && typeof block === "object" && (block as { type?: string }).type === "text") {
      const text = (block as { text?: unknown }).text;
      if (typeof text === "string") textParts.push(text);
    }
  }
  const text = textParts.join("\n").trim();
  const structuredContent =
    result.structuredContent && typeof result.structuredContent === "object" && !Array.isArray(result.structuredContent)
      ? (result.structuredContent as Record<string, unknown>)
      : undefined;

  let parsed: unknown = structuredContent;
  if (parsed === undefined && text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  let ok = !isError;
  if (ok && parsed && typeof parsed === "object" && "success" in parsed) {
    if ((parsed as { success?: unknown }).success === false) {
      ok = false;
    }
  }

  return {
    ok,
    isError,
    text,
    ...(parsed !== undefined ? { parsed } : {}),
    ...(structuredContent ? { structuredContent } : {}),
  };
}

function isSessionInvalidSignal(status: number, message: string): boolean {
  if (status === 404 || status === 409) return true;
  if (status === 400 && /session/i.test(message)) return true;
  return /session\s+(?:not\s+found|expired|invalid|missing)/i.test(message);
}

export class GpmHttpMcpClient {
  readonly url: string;
  private readonly token?: string;
  private readonly defaultTimeoutMs: number;
  private readonly logger: Logger;
  private readonly fetchImpl: typeof fetch;
  private sessionId?: string;
  private serverInfo?: GpmServerInfo;
  private initPromise?: Promise<GpmServerInfo>;
  private nextRequestId = 1;

  constructor(options: GpmHttpMcpClientOptions) {
    this.url = options.url;
    if (options.token) {
      this.token = options.token;
    }
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.logger = options.logger;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  get currentSessionId(): string | undefined {
    return this.sessionId;
  }

  get cachedServerInfo(): GpmServerInfo | undefined {
    return this.serverInfo;
  }

  private buildHeaders(includeSession: boolean): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    if (includeSession && this.sessionId) {
      headers["Mcp-Session-Id"] = this.sessionId;
    }
    return headers;
  }

  private async postJsonRpc(
    body: Record<string, unknown>,
    options: { includeSession: boolean; timeoutMs: number; expectResponse: boolean },
  ): Promise<{ status: number; sessionId?: string; rpc: JsonRpcResponse | null; rawText: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);

    try {
      const response = await this.fetchImpl(this.url, {
        method: "POST",
        headers: this.buildHeaders(options.includeSession),
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const sessionHeader = response.headers.get("mcp-session-id") ?? undefined;
      const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
      const rawText = await response.text();

      if (response.status === 401 || response.status === 403) {
        throw new GpmError(
          "auth_failed",
          `GPMLogin MCP rejected authentication (HTTP ${response.status}). Check your GPMLogin API Bearer token.`,
          { details: { status: response.status, url: this.url } },
        );
      }

      if (!options.expectResponse && response.status >= 200 && response.status < 300) {
        return { status: response.status, ...(sessionHeader ? { sessionId: sessionHeader } : {}), rpc: null, rawText };
      }

      let rpc: JsonRpcResponse | null = null;
      if (contentType.includes("text/event-stream")) {
        rpc = parseSseJsonRpc(rawText);
      } else if (rawText.trim().length > 0) {
        try {
          rpc = JSON.parse(rawText) as JsonRpcResponse;
        } catch {
          rpc = null;
        }
      }

      if (!response.ok) {
        const errMsg = rpc?.error?.message || rawText.trim() || `HTTP ${response.status}`;
        if (options.includeSession && isSessionInvalidSignal(response.status, errMsg)) {
          return {
            status: response.status,
            ...(sessionHeader ? { sessionId: sessionHeader } : {}),
            rpc: rpc ?? { error: { code: response.status, message: errMsg } },
            rawText,
          };
        }
        throw new GpmError("upstream_error", `GPMLogin MCP returned HTTP ${response.status}: ${errMsg}`, {
          retryable: response.status >= 500,
          details: { status: response.status },
        });
      }

      return {
        status: response.status,
        ...(sessionHeader ? { sessionId: sessionHeader } : {}),
        rpc,
        rawText,
      };
    } catch (error) {
      if (error instanceof GpmError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new GpmError(
          "timeout",
          `GPMLogin MCP request timed out after ${Math.round(options.timeoutMs / 1000)}s (${this.url}).`,
          { cause: error, retryable: true },
        );
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new GpmError(
        "connection_refused",
        `Cannot reach GPMLogin MCP at ${this.url}. Ensure GPMLogin app is running and MCP API is enabled. (${message})`,
        { cause: error, retryable: true },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async ensureInitialized(force = false, timeoutMs = this.defaultTimeoutMs): Promise<GpmServerInfo> {
    if (!force && this.sessionId && this.serverInfo) {
      return this.serverInfo;
    }
    if (!force && this.initPromise) {
      return this.initPromise;
    }

    const promise = this.performInitialize(timeoutMs);
    this.initPromise = promise;
    try {
      return await promise;
    } finally {
      if (this.initPromise === promise) {
        delete this.initPromise;
      }
    }
  }

  private async performInitialize(timeoutMs: number): Promise<GpmServerInfo> {
    const id = this.nextRequestId++;
    const response = await this.postJsonRpc(
      {
        jsonrpc: "2.0",
        id,
        method: "initialize",
        params: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: {
            name: SERVER_NAME,
            version: PACKAGE_VERSION,
          },
        },
      },
      { includeSession: false, timeoutMs, expectResponse: true },
    );

    if (response.rpc?.error) {
      throw new GpmError("upstream_error", `GPMLogin MCP initialize failed: ${response.rpc.error.message}`, {
        details: { rpcCode: response.rpc.error.code },
      });
    }

    const result = response.rpc?.result ?? {};
    const rawInfo =
      result.serverInfo && typeof result.serverInfo === "object"
        ? (result.serverInfo as Record<string, unknown>)
        : {};
    const info: GpmServerInfo = {
      name: typeof rawInfo.name === "string" ? rawInfo.name : "gpmlogin",
      ...(typeof rawInfo.title === "string" ? { title: rawInfo.title } : {}),
      ...(typeof rawInfo.version === "string" ? { version: rawInfo.version } : {}),
      ...(typeof result.protocolVersion === "string" ? { protocolVersion: result.protocolVersion } : {}),
      ...(typeof result.instructions === "string" ? { instructions: result.instructions } : {}),
    };

    if (response.sessionId) {
      this.sessionId = response.sessionId;
    }
    this.serverInfo = info;

    try {
      await this.postJsonRpc(
        {
          jsonrpc: "2.0",
          method: "notifications/initialized",
          params: {},
        },
        { includeSession: true, timeoutMs: Math.min(timeoutMs, 5_000), expectResponse: false },
      );
    } catch (error) {
      this.logger.debug("notifications/initialized returned non-fatal response", {
        detail: error instanceof Error ? error.message : String(error),
      });
    }

    return info;
  }

  private async requestWithAutoSession(
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<Record<string, unknown>> {
    await this.ensureInitialized(false, timeoutMs);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const id = this.nextRequestId++;
      const response = await this.postJsonRpc(
        {
          jsonrpc: "2.0",
          id,
          method,
          params,
        },
        { includeSession: true, timeoutMs, expectResponse: true },
      );

      if (response.sessionId) {
        this.sessionId = response.sessionId;
      }

      const rpcError = response.rpc?.error;
      if (rpcError) {
        if (attempt === 0 && isSessionInvalidSignal(response.status, rpcError.message)) {
          this.logger.info("Refreshing expired GPMLogin MCP session", { url: this.url });
          delete this.sessionId;
          await this.ensureInitialized(true, timeoutMs);
          continue;
        }
        throw new GpmError("upstream_error", `GPMLogin MCP ${method} failed: ${rpcError.message}`, {
          details: { rpcCode: rpcError.code, method },
        });
      }

      if (!response.rpc?.result || typeof response.rpc.result !== "object") {
        throw new GpmError("upstream_error", `GPMLogin MCP returned an empty or malformed response for ${method}.`);
      }

      return response.rpc.result;
    }

    throw new GpmError("upstream_error", `GPMLogin MCP session could not be established for ${method}.`);
  }

  async listTools(timeoutMs = this.defaultTimeoutMs): Promise<UpstreamToolDescriptor[]> {
    const result = await this.requestWithAutoSession("tools/list", {}, timeoutMs);
    const tools = Array.isArray(result.tools) ? result.tools : [];
    return tools
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => ({
        name: String(item.name ?? ""),
        ...(typeof item.title === "string" ? { title: item.title } : {}),
        ...(typeof item.description === "string" ? { description: item.description } : {}),
        ...(item.inputSchema && typeof item.inputSchema === "object"
          ? { inputSchema: item.inputSchema as Record<string, unknown> }
          : {}),
        ...(item.annotations && typeof item.annotations === "object"
          ? { annotations: item.annotations as Record<string, unknown> }
          : {}),
      }))
      .filter((tool) => tool.name.length > 0);
  }

  async callTool(
    toolName: string,
    args: Record<string, unknown> = {},
    timeoutMs = this.defaultTimeoutMs,
  ): Promise<UpstreamCallResult> {
    const result = await this.requestWithAutoSession(
      "tools/call",
      {
        name: toolName,
        arguments: args,
      },
      timeoutMs,
    );
    return parseToolResultPayload(result);
  }

  async close(): Promise<void> {
    if (!this.sessionId) return;
    const sid = this.sessionId;
    delete this.sessionId;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3_000);
      try {
        await this.fetchImpl(this.url, {
          method: "DELETE",
          headers: {
            ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
            "Mcp-Session-Id": sid,
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Best-effort session teardown.
    }
  }
}
