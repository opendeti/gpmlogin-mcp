import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { GpmError } from "../../src/domain/errors.js";
import { GpmHttpMcpClient } from "../../src/infra/http-mcp-client.js";
import { noopLogger } from "../../src/infra/logger.js";
import { GpmStore } from "../../src/infra/store.js";

test("GpmStore manages multiple instances, default selection, and fallback dataDir", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gpm-store-test-"));
  const fallbackDir = mkdtempSync(path.join(os.tmpdir(), "gpm-fallback-test-"));

  try {
    const fallbackStore = new GpmStore({
      dataDir: fallbackDir,
      defaultUrl: "http://127.0.0.1:9495/mcp",
    });
    await fallbackStore.saveInstance({
      instanceId: "default",
      url: "http://127.0.0.1:9495/mcp",
      token: "fallback-secret-token-1234",
      label: "Local GPM",
    });

    const primaryStore = new GpmStore({
      dataDir: dir,
      fallbackDataDir: fallbackDir,
      defaultUrl: "http://127.0.0.1:9495/mcp",
    });
    const resolvedFallback = await primaryStore.resolveInstance();
    assert.equal(resolvedFallback.source, "fallback_store");
    assert.equal(resolvedFallback.token, "fallback-secret-token-1234");

    await primaryStore.saveInstance({
      instanceId: "default",
      url: "http://127.0.0.1:9495/mcp",
      token: "primary-token-aaaa1111",
    });
    await primaryStore.saveInstance({
      instanceId: "vps-1",
      url: "http://10.0.0.5:9495/mcp",
      token: "remote-token-bbbb2222",
      setDefault: true,
    });

    const listed = await primaryStore.listInstances();
    assert.equal(listed.defaultInstanceId, "vps-1");
    assert.equal(listed.instances.length, 2);
    assert.equal(listed.instances[0]?.instanceId, "vps-1");
    assert.equal(listed.instances[0]?.tokenPreview, "remo...2222");

    await primaryStore.setDefaultInstance("default");
    const def = await primaryStore.resolveInstance();
    assert.equal(def.id, "default");
    assert.equal(def.source, "store");

    const removed = await primaryStore.removeInstance("vps-1");
    assert.equal(removed.removed, true);
    assert.equal(removed.defaultInstanceId, "default");
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(fallbackDir, { recursive: true, force: true });
  }
});

test("GpmHttpMcpClient handles Streamable HTTP JSON, SSE, session expiry retry, and 401 auth errors", async () => {
  let validSession = "sid-initial";
  let initCalls = 0;
  let expiredOnce = false;

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = chunks.length > 0 ? (JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>) : {};

    if (req.headers.authorization !== "Bearer test-secret-token") {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    if (req.method === "DELETE") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (body.method === "initialize") {
      initCalls += 1;
      validSession = `sid-${initCalls}`;
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Mcp-Session-Id": validSession,
      });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            protocolVersion: "2025-03-26",
            serverInfo: { name: "gpmlogin", title: "GPMLogin Global", version: "5.1.8-stable" },
          },
        }),
      );
      return;
    }

    if (body.method === "notifications/initialized") {
      res.writeHead(202);
      res.end();
      return;
    }

    const reqSid = req.headers["mcp-session-id"];
    if (!expiredOnce && body.method === "tools/call") {
      expiredOnce = true;
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, error: { code: -32000, message: "Session expired" } }));
      return;
    }

    if (reqSid !== validSession) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, error: { code: -32000, message: "Invalid session" } }));
      return;
    }

    if (body.method === "tools/list") {
      // Respond via SSE to verify text/event-stream parsing too.
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const payload = JSON.stringify({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          tools: [{ name: "list_profiles", title: "List profiles", description: "List profiles" }],
        },
      });
      res.end(`event: message\ndata: ${payload}\n\n`);
      return;
    }

    if (body.method === "tools/call") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            content: [{ type: "text", text: JSON.stringify({ success: true, data: { total: 2 }, message: "OK" }) }],
            structuredContent: { success: true, data: { total: 2 }, message: "OK" },
            isError: false,
          },
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}/mcp`;

  try {
    const client = new GpmHttpMcpClient({
      url,
      token: "test-secret-token",
      logger: noopLogger,
    });

    const tools = await client.listTools();
    assert.equal(tools.length, 1);
    assert.equal(tools[0]?.name, "list_profiles");
    assert.equal(initCalls, 1);

    // First call triggers simulated 404 Session expired -> auto re-init -> retry succeeds!
    const callRes = await client.callTool("list_profiles", { page: 1 });
    assert.equal(callRes.ok, true);
    assert.equal(initCalls, 2);
    assert.deepEqual((callRes.parsed as { data: { total: number } }).data, { total: 2 });
    await client.close();

    const badClient = new GpmHttpMcpClient({
      url,
      token: "wrong-token",
      logger: noopLogger,
    });
    await assert.rejects(
      () => badClient.listTools(),
      (err: unknown) => err instanceof GpmError && err.code === "auth_failed",
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
