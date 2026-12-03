import { createHash } from "node:crypto";
import {
  DEFAULT_BATCH_CONCURRENCY,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_START_TIMEOUT_MS,
  MAX_BATCH_CONCURRENCY,
  MAX_BATCH_PROFILES,
} from "../config/constants.js";
import type { DataDirSource } from "../config/env.js";
import { GpmError, maskSecretPreview, toGpmError } from "../domain/errors.js";
import type {
  GpmServerInfo,
  PublicInstanceSummary,
  ResolvedInstance,
  TileLayoutOptions,
  TrackedRunningProfile,
  UpstreamCallResult,
  UpstreamToolDescriptor,
} from "../domain/types.js";
import { computeTilePosition, validateInstanceId, validateRequiredId } from "../domain/validation.js";
import { GpmHttpMcpClient } from "../infra/http-mcp-client.js";
import type { Logger } from "../infra/logger.js";
import type { GpmStore, SaveInstanceInput } from "../infra/store.js";
import { PACKAGE_VERSION, SERVER_NAME } from "../version.js";

export interface GpmServiceOptions {
  readonly store: GpmStore;
  readonly dataDirSource: DataDirSource;
  readonly requestTimeoutMs?: number;
  readonly startTimeoutMs?: number;
  readonly logger: Logger;
  readonly fetchImpl?: typeof fetch;
}

interface ClientPoolEntry {
  readonly fingerprint: string;
  readonly client: GpmHttpMcpClient;
}

export interface GpmToolEnvelope {
  readonly ok: boolean;
  readonly instanceId: string;
  readonly url: string;
  readonly tool: string;
  readonly message?: string;
  readonly data?: unknown;
  readonly rawText?: string;
}

function hashConfig(url: string, token?: string): string {
  return createHash("sha256").update(`${url}\n${token ?? ""}`).digest("hex").slice(0, 16);
}

function extractCdpFields(payload: unknown): {
  remoteDebuggingPort?: number;
  websocketDebuggingUrl?: string;
} {
  if (!payload || typeof payload !== "object") return {};
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object" && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : root;

  const rawPort = data.remote_debugging_port ?? data.remoteDebuggingPort ?? data.port;
  const port =
    typeof rawPort === "number" && Number.isInteger(rawPort) && rawPort > 0
      ? rawPort
      : typeof rawPort === "string" && /^\d+$/.test(rawPort.trim())
        ? Number.parseInt(rawPort.trim(), 10)
        : undefined;

  const wsUrl =
    typeof data.websocket_debugging_url === "string"
      ? data.websocket_debugging_url
      : typeof data.websocketDebuggingUrl === "string"
        ? data.websocketDebuggingUrl
        : typeof data.wsEndpoint === "string"
          ? data.wsEndpoint
          : undefined;

  return {
    ...(port !== undefined ? { remoteDebuggingPort: port } : {}),
    ...(wsUrl ? { websocketDebuggingUrl: wsUrl } : {}),
  };
}

function extractEnvelopeFields(result: UpstreamCallResult): {
  data?: unknown;
  message?: string;
} {
  const parsed = result.parsed;
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    const message = typeof obj.message === "string" ? obj.message : undefined;
    if ("data" in obj) {
      return {
        data: obj.data,
        ...(message ? { message } : {}),
      };
    }
    return {
      data: obj,
      ...(message ? { message } : {}),
    };
  }
  return {
    ...(parsed !== undefined ? { data: parsed } : {}),
    ...(result.text ? { message: result.text } : {}),
  };
}

async function runWithConcurrency<TInput, TOutput>(
  items: readonly TInput[],
  concurrency: number,
  worker: (item: TInput, index: number) => Promise<TOutput>,
): Promise<TOutput[]> {
  const results = new Array<TOutput>(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx] as TInput, idx);
    }
  });

  await Promise.all(runners);
  return results;
}

export class GpmService {
  private readonly store: GpmStore;
  private readonly dataDirSource: DataDirSource;
  private readonly requestTimeoutMs: number;
  private readonly startTimeoutMs: number;
  private readonly logger: Logger;
  private readonly fetchImpl: typeof fetch;
  private readonly clients = new Map<string, ClientPoolEntry>();
  private readonly runningProfiles = new Map<string, TrackedRunningProfile>();

  constructor(options: GpmServiceOptions) {
    this.store = options.store;
    this.dataDirSource = options.dataDirSource;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.startTimeoutMs = options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS;
    this.logger = options.logger;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private getClientForInstance(instance: ResolvedInstance): GpmHttpMcpClient {
    const fp = hashConfig(instance.url, instance.token);
    const existing = this.clients.get(instance.id);
    if (existing && existing.fingerprint === fp) {
      return existing.client;
    }
    if (existing) {
      void existing.client.close();
      this.clients.delete(instance.id);
    }
    const client = new GpmHttpMcpClient({
      url: instance.url,
      ...(instance.token ? { token: instance.token } : {}),
      defaultTimeoutMs: this.requestTimeoutMs,
      logger: this.logger.child(`client:${instance.id}`),
      fetchImpl: this.fetchImpl,
    });
    this.clients.set(instance.id, { fingerprint: fp, client });
    return client;
  }

  private async evictClient(instanceId: string): Promise<void> {
    const existing = this.clients.get(instanceId);
    if (!existing) return;
    this.clients.delete(instanceId);
    await existing.client.close();
  }

  private trackedKey(instanceId: string, profileId: string): string {
    return `${instanceId}::${profileId}`;
  }

  async listInstances(): Promise<{
    defaultInstanceId: string;
    count: number;
    instances: PublicInstanceSummary[];
  }> {
    const listed = await this.store.listInstances();
    return {
      defaultInstanceId: listed.defaultInstanceId,
      count: listed.instances.length,
      instances: listed.instances,
    };
  }

  async saveInstance(
    input: SaveInstanceInput & { readonly verifyLive?: boolean },
  ): Promise<{
    saved: true;
    instance: PublicInstanceSummary;
    liveCheck?: {
      reachable: boolean;
      serverInfo?: GpmServerInfo;
      upstreamToolCount?: number;
      error?: string;
    };
  }> {
    const saved = await this.store.saveInstance(input);
    await this.evictClient(saved.instanceId);

    if (!input.verifyLive) {
      return { saved: true, instance: saved };
    }

    try {
      const resolved = await this.store.resolveInstance(saved.instanceId);
      const client = this.getClientForInstance(resolved);
      const serverInfo = await client.ensureInitialized(true, this.requestTimeoutMs);
      const tools = await client.listTools(this.requestTimeoutMs);
      await this.store.recordVerification(saved.instanceId, serverInfo);
      const refreshedList = await this.store.listInstances();
      const refreshed =
        refreshedList.instances.find((item) => item.instanceId === saved.instanceId) ?? saved;
      return {
        saved: true,
        instance: refreshed,
        liveCheck: {
          reachable: true,
          serverInfo,
          upstreamToolCount: tools.length,
        },
      };
    } catch (error) {
      const gpmError = toGpmError(error);
      return {
        saved: true,
        instance: saved,
        liveCheck: {
          reachable: false,
          error: gpmError.message,
        },
      };
    }
  }

  async setDefaultInstance(instanceId: string): Promise<{
    defaultInstanceId: string;
    instance: PublicInstanceSummary;
  }> {
    const instance = await this.store.setDefaultInstance(instanceId);
    return {
      defaultInstanceId: instance.instanceId,
      instance,
    };
  }

  async removeInstance(instanceId: string): Promise<{
    removed: boolean;
    instanceId: string;
    defaultInstanceId: string;
  }> {
    const id = validateInstanceId(instanceId);
    await this.evictClient(id);
    const result = await this.store.removeInstance(id);
    for (const [key, tracked] of this.runningProfiles.entries()) {
      if (tracked.instanceId === id) {
        this.runningProfiles.delete(key);
      }
    }
    return {
      removed: result.removed,
      instanceId: id,
      defaultInstanceId: result.defaultInstanceId,
    };
  }

  async doctor(options: { instanceId?: string; verifyLive?: boolean } = {}): Promise<{
    server: string;
    version: string;
    nodeVersion: string;
    platform: NodeJS.Platform;
    dataDir: string;
    dataDirSource: DataDirSource;
    fallbackDataDir?: string;
    configuredInstanceCount: number;
    defaultInstanceId: string;
    activeInstance: {
      instanceId: string;
      url: string;
      source: ResolvedInstance["source"];
      tokenConfigured: boolean;
      tokenPreview?: string;
    };
    reachable: boolean;
    readyForUse: boolean;
    serverInfo?: GpmServerInfo;
    upstreamToolCount?: number;
    trackedRunningProfiles: number;
    error?: { code: string; message: string };
  }> {
    const listed = await this.store.listInstances();
    const resolved = await this.store.resolveInstance(options.instanceId);
    const preview = maskSecretPreview(resolved.token);
    const verifyLive = options.verifyLive !== false;

    const base = {
      server: SERVER_NAME,
      version: PACKAGE_VERSION,
      nodeVersion: process.version,
      platform: process.platform,
      dataDir: this.store.dataDir,
      dataDirSource: this.dataDirSource,
      ...(this.store.fallbackDataDir ? { fallbackDataDir: this.store.fallbackDataDir } : {}),
      configuredInstanceCount: listed.instances.length,
      defaultInstanceId: listed.defaultInstanceId,
      activeInstance: {
        instanceId: resolved.id,
        url: resolved.url,
        source: resolved.source,
        tokenConfigured: Boolean(resolved.token),
        ...(preview ? { tokenPreview: preview } : {}),
      },
      trackedRunningProfiles: this.runningProfiles.size,
    };

    if (!verifyLive) {
      return {
        ...base,
        reachable: false,
        readyForUse: Boolean(resolved.token),
      };
    }

    try {
      const client = this.getClientForInstance(resolved);
      const serverInfo = await client.ensureInitialized(false, this.requestTimeoutMs);
      const tools = await client.listTools(this.requestTimeoutMs);
      if (resolved.source === "store") {
        await this.store.recordVerification(resolved.id, serverInfo).catch(() => undefined);
      }
      return {
        ...base,
        reachable: true,
        readyForUse: true,
        serverInfo,
        upstreamToolCount: tools.length,
      };
    } catch (error) {
      const gpmError = toGpmError(error);
      return {
        ...base,
        reachable: false,
        readyForUse: false,
        error: {
          code: gpmError.code,
          message: gpmError.message,
        },
      };
    }
  }

  async listUpstreamTools(instanceId?: string): Promise<{
    instanceId: string;
    url: string;
    serverInfo?: GpmServerInfo;
    count: number;
    tools: UpstreamToolDescriptor[];
  }> {
    const resolved = await this.store.resolveInstance(instanceId);
    const client = this.getClientForInstance(resolved);
    const serverInfo = await client.ensureInitialized(false, this.requestTimeoutMs);
    const tools = await client.listTools(this.requestTimeoutMs);
    return {
      instanceId: resolved.id,
      url: resolved.url,
      serverInfo,
      count: tools.length,
      tools,
    };
  }

  async callUpstreamTool(
    toolName: string,
    args: Record<string, unknown> = {},
    options: { instanceId?: string; timeoutMs?: number } = {},
  ): Promise<GpmToolEnvelope> {
    const resolved = await this.store.resolveInstance(options.instanceId);
    const client = this.getClientForInstance(resolved);
    const cleanedArgs: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(args)) {
      if (value !== undefined) {
        cleanedArgs[key] = value;
      }
    }

    const result = await client.callTool(toolName, cleanedArgs, options.timeoutMs ?? this.requestTimeoutMs);
    const extracted = extractEnvelopeFields(result);

    if (!result.ok) {
      throw new GpmError(
        "upstream_error",
        extracted.message || result.text || `GPMLogin tool '${toolName}' failed.`,
        {
          details: {
            instanceId: resolved.id,
            tool: toolName,
            ...(extracted.data !== undefined ? { data: extracted.data } : {}),
          },
        },
      );
    }

    return {
      ok: true,
      instanceId: resolved.id,
      url: resolved.url,
      tool: toolName,
      ...(extracted.message ? { message: extracted.message } : {}),
      ...(extracted.data !== undefined ? { data: extracted.data } : {}),
      ...(extracted.data === undefined && result.text ? { rawText: result.text } : {}),
    };
  }

  async deleteProfile(params: {
    id: string;
    mode?: "soft" | "hard";
    confirmHardDelete?: boolean;
    instanceId?: string;
  }): Promise<GpmToolEnvelope> {
    const id = validateRequiredId(params.id, "id");
    const mode = params.mode ?? "soft";
    if (mode === "hard" && params.confirmHardDelete !== true) {
      throw new GpmError(
        "hard_delete_confirmation_required",
        "Refusing to permanently delete profile (mode='hard') without confirmHardDelete=true. Ask the user for explicit confirmation first or use mode='soft'.",
      );
    }
    const envelope = await this.callUpstreamTool("delete_profile", { id, mode }, { ...(params.instanceId ? { instanceId: params.instanceId } : {}) });
    this.runningProfiles.delete(this.trackedKey(envelope.instanceId, id));
    return envelope;
  }

  async startProfile(params: {
    id: string;
    remote_debugging_port?: number;
    window_scale?: number;
    window_pos?: string;
    window_size?: string;
    skip_proxy_check?: boolean;
    addition_args?: string;
    instanceId?: string;
  }): Promise<
    GpmToolEnvelope & {
      profileId: string;
      remoteDebuggingPort?: number;
      websocketDebuggingUrl?: string;
    }
  > {
    const id = validateRequiredId(params.id, "id");
    const envelope = await this.callUpstreamTool(
      "start_profile",
      {
        id,
        remote_debugging_port: params.remote_debugging_port,
        window_scale: params.window_scale,
        window_pos: params.window_pos,
        window_size: params.window_size,
        skip_proxy_check: params.skip_proxy_check,
        addition_args: params.addition_args,
      },
      {
        ...(params.instanceId ? { instanceId: params.instanceId } : {}),
        timeoutMs: this.startTimeoutMs,
      },
    );

    const cdp = extractCdpFields(envelope.data);
    this.runningProfiles.set(this.trackedKey(envelope.instanceId, id), {
      instanceId: envelope.instanceId,
      profileId: id,
      ...(cdp.remoteDebuggingPort !== undefined ? { remoteDebuggingPort: cdp.remoteDebuggingPort } : {}),
      ...(cdp.websocketDebuggingUrl ? { websocketDebuggingUrl: cdp.websocketDebuggingUrl } : {}),
      startedAt: new Date().toISOString(),
    });

    return {
      ...envelope,
      profileId: id,
      ...cdp,
    };
  }

  async stopProfile(params: { id: string; instanceId?: string }): Promise<GpmToolEnvelope & { profileId: string }> {
    const id = validateRequiredId(params.id, "id");
    const envelope = await this.callUpstreamTool(
      "stop_profile",
      { id },
      { ...(params.instanceId ? { instanceId: params.instanceId } : {}) },
    );
    this.runningProfiles.delete(this.trackedKey(envelope.instanceId, id));
    return {
      ...envelope,
      profileId: id,
    };
  }

  async startProfilesBatch(params: {
    profileIds: readonly string[];
    concurrency?: number;
    window_scale?: number;
    skip_proxy_check?: boolean;
    addition_args?: string;
    tileLayout?: TileLayoutOptions;
    instanceId?: string;
  }): Promise<{
    ok: boolean;
    instanceId: string;
    total: number;
    succeeded: number;
    failed: number;
    concurrency: number;
    results: Array<{
      profileId: string;
      ok: boolean;
      remoteDebuggingPort?: number;
      websocketDebuggingUrl?: string;
      window_pos?: string;
      window_size?: string;
      data?: unknown;
      error?: string;
    }>;
  }> {
    const uniqueIds = [...new Set(params.profileIds.map((id) => validateRequiredId(id, "profileIds[]")))];
    if (uniqueIds.length === 0) {
      throw new GpmError("validation_error", "profileIds must contain at least one profile ID.");
    }
    if (uniqueIds.length > MAX_BATCH_PROFILES) {
      throw new GpmError("validation_error", `profileIds cannot exceed ${MAX_BATCH_PROFILES} profiles per batch.`);
    }

    const resolved = await this.store.resolveInstance(params.instanceId);
    const concurrency = Math.max(
      1,
      Math.min(params.concurrency ?? DEFAULT_BATCH_CONCURRENCY, MAX_BATCH_CONCURRENCY),
    );

    const tile = params.tileLayout
      ? {
          columns: Math.max(1, params.tileLayout.columns ?? 3),
          width: Math.max(320, params.tileLayout.width ?? 640),
          height: Math.max(240, params.tileLayout.height ?? 500),
          startX: params.tileLayout.startX ?? 0,
          startY: params.tileLayout.startY ?? 0,
          gapX: params.tileLayout.gapX ?? 16,
          gapY: params.tileLayout.gapY ?? 16,
        }
      : undefined;

    const results = await runWithConcurrency(uniqueIds, concurrency, async (profileId, index) => {
      const geometry = tile ? computeTilePosition(index, tile) : undefined;
      try {
        const started = await this.startProfile({
          id: profileId,
          instanceId: resolved.id,
          ...(params.window_scale !== undefined ? { window_scale: params.window_scale } : {}),
          ...(params.skip_proxy_check !== undefined ? { skip_proxy_check: params.skip_proxy_check } : {}),
          ...(params.addition_args !== undefined ? { addition_args: params.addition_args } : {}),
          ...(geometry ? { window_pos: geometry.window_pos, window_size: geometry.window_size } : {}),
        });
        return {
          profileId,
          ok: true,
          ...(started.remoteDebuggingPort !== undefined
            ? { remoteDebuggingPort: started.remoteDebuggingPort }
            : {}),
          ...(started.websocketDebuggingUrl
            ? { websocketDebuggingUrl: started.websocketDebuggingUrl }
            : {}),
          ...(geometry ? { window_pos: geometry.window_pos, window_size: geometry.window_size } : {}),
          ...(started.data !== undefined ? { data: started.data } : {}),
        };
      } catch (error) {
        const gpmError = toGpmError(error);
        return {
          profileId,
          ok: false,
          error: gpmError.message,
        };
      }
    });

    const succeeded = results.filter((r) => r.ok).length;
    const failed = results.length - succeeded;

    return {
      ok: failed === 0,
      instanceId: resolved.id,
      total: results.length,
      succeeded,
      failed,
      concurrency,
      results,
    };
  }

  async stopProfilesBatch(params: {
    profileIds?: readonly string[];
    allTracked?: boolean;
    concurrency?: number;
    instanceId?: string;
  }): Promise<{
    ok: boolean;
    instanceId: string;
    total: number;
    succeeded: number;
    failed: number;
    results: Array<{
      profileId: string;
      ok: boolean;
      error?: string;
    }>;
  }> {
    const resolved = await this.store.resolveInstance(params.instanceId);
    let targets: string[];
    if (params.allTracked) {
      targets = [...this.runningProfiles.values()]
        .filter((item) => item.instanceId === resolved.id)
        .map((item) => item.profileId);
    } else {
      targets = [...new Set((params.profileIds ?? []).map((id) => validateRequiredId(id, "profileIds[]")))];
    }

    if (targets.length === 0) {
      return {
        ok: true,
        instanceId: resolved.id,
        total: 0,
        succeeded: 0,
        failed: 0,
        results: [],
      };
    }

    const concurrency = Math.max(
      1,
      Math.min(params.concurrency ?? DEFAULT_BATCH_CONCURRENCY, MAX_BATCH_CONCURRENCY),
    );

    const results = await runWithConcurrency(targets, concurrency, async (profileId) => {
      try {
        await this.stopProfile({ id: profileId, instanceId: resolved.id });
        return { profileId, ok: true };
      } catch (error) {
        return { profileId, ok: false, error: toGpmError(error).message };
      }
    });

    const succeeded = results.filter((r) => r.ok).length;
    const failed = results.length - succeeded;

    return {
      ok: failed === 0,
      instanceId: resolved.id,
      total: results.length,
      succeeded,
      failed,
      results,
    };
  }

  private async probeLocalCdp(port: number): Promise<{ alive: boolean; browserVersion?: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1_500);
    try {
      const response = await this.fetchImpl(`http://127.0.0.1:${port}/json/version`, {
        method: "GET",
        signal: controller.signal,
      });
      if (!response.ok) return { alive: false };
      const body = (await response.json()) as { Browser?: string };
      return {
        alive: true,
        ...(typeof body.Browser === "string" ? { browserVersion: body.Browser } : {}),
      };
    } catch {
      return { alive: false };
    } finally {
      clearTimeout(timer);
    }
  }

  async listRunningProfiles(options: { instanceId?: string; probeCdp?: boolean } = {}): Promise<{
    count: number;
    profiles: TrackedRunningProfile[];
  }> {
    const filterInstanceId = options.instanceId ? validateInstanceId(options.instanceId) : undefined;
    const items = [...this.runningProfiles.values()].filter(
      (item) => !filterInstanceId || item.instanceId === filterInstanceId,
    );

    if (!options.probeCdp) {
      return { count: items.length, profiles: items };
    }

    const probed = await Promise.all(
      items.map(async (item) => {
        if (!item.remoteDebuggingPort) return item;
        const resolved = await this.store.resolveInstance(item.instanceId).catch(() => undefined);
        const isLocal =
          !resolved || /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(resolved.url);
        if (!isLocal) return item;
        const status = await this.probeLocalCdp(item.remoteDebuggingPort);
        return {
          ...item,
          cdpAlive: status.alive,
          ...(status.browserVersion ? { browserVersion: status.browserVersion } : {}),
        };
      }),
    );

    return { count: probed.length, profiles: probed };
  }

  async callRaw(params: {
    toolName: string;
    arguments?: Record<string, unknown>;
    confirmHardDelete?: boolean;
    instanceId?: string;
    timeoutMs?: number;
  }): Promise<GpmToolEnvelope> {
    const toolName = validateRequiredId(params.toolName, "toolName");
    const args = params.arguments ?? {};
    if (toolName === "delete_profile" && args.mode === "hard" && params.confirmHardDelete !== true) {
      throw new GpmError(
        "hard_delete_confirmation_required",
        "Refusing to run delete_profile with mode='hard' without confirmHardDelete=true.",
      );
    }
    return this.callUpstreamTool(toolName, args, {
      ...(params.instanceId ? { instanceId: params.instanceId } : {}),
      ...(params.timeoutMs !== undefined ? { timeoutMs: params.timeoutMs } : {}),
    });
  }

  async close(): Promise<void> {
    const entries = [...this.clients.values()];
    this.clients.clear();
    await Promise.allSettled(entries.map((entry) => entry.client.close()));
  }
}
