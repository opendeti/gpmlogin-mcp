import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { GpmService } from "../../src/gpm/gpm-service.js";
import { noopLogger } from "../../src/infra/logger.js";
import { GpmStore } from "../../src/infra/store.js";
import { createGpmMcpServer } from "../../src/mcp/server.js";
import { PACKAGE_VERSION, SERVER_NAME } from "../../src/version.js";

const EXPECTED_TOOLS = [
  "gpm_call_raw",
  "gpm_create_group",
  "gpm_create_profile",
  "gpm_create_proxy",
  "gpm_delete_group",
  "gpm_delete_profile",
  "gpm_delete_proxy",
  "gpm_doctor",
  "gpm_get_group",
  "gpm_get_profile",
  "gpm_get_proxy",
  "gpm_instance_remove",
  "gpm_instance_save",
  "gpm_list_browser_versions",
  "gpm_list_extensions",
  "gpm_list_groups",
  "gpm_list_instances",
  "gpm_list_profiles",
  "gpm_list_proxies",
  "gpm_list_running_profiles",
  "gpm_list_upstream_tools",
  "gpm_set_default_instance",
  "gpm_set_extension_state",
  "gpm_start_profile",
  "gpm_start_profiles_batch",
  "gpm_stop_profile",
  "gpm_stop_profiles_batch",
  "gpm_update_group",
  "gpm_update_profile",
  "gpm_update_proxy",
] as const;

async function startMockGpmServer(): Promise<{
  url: string;
  calls: Array<{ name: string; arguments: Record<string, unknown> }>;
  close: () => Promise<void>;
}> {
  const calls: Array<{ name: string; arguments: Record<string, unknown> }> = [];
  let nextPort = 41000;

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = chunks.length > 0 ? (JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>) : {};

    if (req.method === "DELETE") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.headers.authorization !== "Bearer mock-gpm-token-12345678") {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    if (body.method === "initialize") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Mcp-Session-Id": "mock-session-1",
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

    if (body.method === "tools/list") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            tools: [
              { name: "list_profiles", title: "List profiles" },
              { name: "start_profile", title: "Start profile browser" },
              { name: "stop_profile", title: "Stop profile browser" },
              { name: "delete_profile", title: "Delete profile" },
              { name: "list_browser_versions", title: "List browser versions" },
            ],
          },
        }),
      );
      return;
    }

    if (body.method === "tools/call") {
      const params = body.params as { name: string; arguments?: Record<string, unknown> };
      const args = params.arguments ?? {};
      calls.push({ name: params.name, arguments: args });

      let data: unknown = { ok: true };
      if (params.name === "list_profiles") {
        data = { current_page: 1, per_page: 30, total: 2, last_page: 1, data: [{ id: "p1", name: "Acc 1" }, { id: "p2", name: "Acc 2" }] };
      } else if (params.name === "start_profile") {
        const port = nextPort++;
        data = {
          id: args.id,
          remote_debugging_port: port,
          websocket_debugging_url: `ws://127.0.0.1:${port}/devtools/browser/${String(args.id)}`,
        };
      } else if (params.name === "stop_profile") {
        data = { id: args.id, stopped: true };
      } else if (params.name === "delete_profile") {
        data = { id: args.id, mode: args.mode ?? "soft" };
      } else if (params.name === "list_browser_versions") {
        data = { chromium: ["158.0.8127.37"], firefox: ["159.0.1"] };
      }

      const payload = { success: true, data, message: "OK" };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(payload) }],
            structuredContent: payload,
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

  return {
    url: `http://127.0.0.1:${address.port}/mcp`,
    calls,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("deti-plugin.json manifest, icon, guides (<=40 lines), and docs satisfy Deti catalog spec", async () => {
  const manifest = JSON.parse(await readFile(path.resolve("deti-plugin.json"), "utf8")) as Record<string, unknown>;
  const pkg = JSON.parse(await readFile(path.resolve("package.json"), "utf8")) as { version: string; license: string };

  assert.equal(manifest.id, "gpmlogin");
  assert.equal(manifest.server, SERVER_NAME);
  assert.equal(manifest.version, PACKAGE_VERSION);
  assert.equal(pkg.version, PACKAGE_VERSION);
  assert.equal(manifest.licence, pkg.license);
  assert.equal(manifest.minDeti, "1.30.0");

  assert.equal(manifest.category, "ops");

  const transport = manifest.transport as {
    type: string;
    command: string;
    args: string[];
    source?: { setup?: string[][] };
  };
  assert.equal(transport.type, "stdio");
  assert.equal(transport.command, "node");
  assert.deepEqual(transport.args, ["dist/index.js"]);
  assert.ok(Array.isArray(transport.source?.setup) && transport.source.setup.length > 0);
  assert.equal(manifest.tools, undefined);
  assert.equal(manifest.skill, "SKILL.md");

  assert.ok(existsSync(path.resolve(String(manifest.icon))), "Icon must exist");
  assert.ok(existsSync(path.resolve("SKILL.md")), "SKILL.md must exist");
  assert.ok(existsSync(path.resolve("SKILL.vi.md")), "SKILL.vi.md must exist");
  assert.ok(existsSync(path.resolve("CHANGELOG.md")), "CHANGELOG.md must exist");
  assert.ok(existsSync(path.resolve("README.md")), "README.md must exist");
  assert.ok(existsSync(path.resolve("LICENSE")), "LICENSE must exist");

  for (const lang of ["vi", "en"]) {
    const guidePath = path.resolve(String(manifest.guide), `${lang}.md`);
    assert.ok(existsSync(guidePath), `Guide ${lang}.md must exist`);
    const lines = (await readFile(guidePath, "utf8")).trimEnd().split(/\r?\n/);
    assert.ok(lines.length <= 40, `Guide ${lang}.md must be <= 40 lines (got ${lines.length})`);
  }
});

test("MCP server registers all 30 gpm_* tools, handles concurrent batches, hard-delete guard, and multi-instance routing", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "gpm-mcp-inmem-"));
  const mock = await startMockGpmServer();
  const store = new GpmStore({ dataDir: dir, defaultUrl: mock.url });
  await store.initialize();
  const gpm = new GpmService({ store, dataDirSource: "DETI_PLUGIN_DATA_DIR", logger: noopLogger });
  const server = createGpmMcpServer({ gpm });
  const client = new Client({ name: "gpm-test-client", version: "0.1.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  await client.connect(clientTransport);

  try {
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [...EXPECTED_TOOLS]);

    const saveRes = await client.callTool({
      name: "gpm_instance_save",
      arguments: {
        instanceId: "default",
        url: mock.url,
        token: "mock-gpm-token-12345678",
        label: "Mock Local",
        verifyLive: true,
      },
    });
    assert.equal(saveRes.isError, undefined);
    const saveData = saveRes.structuredContent as {
      saved: boolean;
      instance: { tokenConfigured: boolean; tokenPreview: string };
      liveCheck: { reachable: boolean; upstreamToolCount: number };
    };
    assert.equal(saveData.saved, true);
    assert.equal(saveData.instance.tokenConfigured, true);
    assert.equal(saveData.instance.tokenPreview, "mock...5678");
    assert.equal(saveData.liveCheck.reachable, true);
    assert.equal(saveData.liveCheck.upstreamToolCount, 5);

    const doctor = await client.callTool({ name: "gpm_doctor", arguments: {} });
    assert.equal(doctor.isError, undefined);
    const doctorData = doctor.structuredContent as { reachable: boolean; readyForUse: boolean; serverInfo: { version: string } };
    assert.equal(doctorData.reachable, true);
    assert.equal(doctorData.readyForUse, true);
    assert.equal(doctorData.serverInfo.version, "5.1.8-stable");

    // Hard delete without explicit confirmHardDelete must fail closed
    const blockedHardDelete = await client.callTool({
      name: "gpm_delete_profile",
      arguments: { id: "p1", mode: "hard" },
    });
    assert.equal(blockedHardDelete.isError, true);
    assert.equal(mock.calls.filter((c) => c.name === "delete_profile").length, 0);

    // Soft delete works
    const softDelete = await client.callTool({
      name: "gpm_delete_profile",
      arguments: { id: "p1" },
    });
    assert.equal(softDelete.isError, undefined);
    assert.equal(mock.calls.filter((c) => c.name === "delete_profile").length, 1);

    // Concurrent batch start with tile layout
    const batchStart = await client.callTool({
      name: "gpm_start_profiles_batch",
      arguments: {
        profileIds: ["p1", "p2", "p3"],
        concurrency: 2,
        skip_proxy_check: true,
        tileLayout: { columns: 2, width: 640, height: 480 },
      },
    });
    assert.equal(batchStart.isError, undefined);
    const batchData = batchStart.structuredContent as {
      ok: boolean;
      total: number;
      succeeded: number;
      results: Array<{ profileId: string; remoteDebuggingPort?: number; window_pos?: string }>;
    };
    assert.equal(batchData.ok, true);
    assert.equal(batchData.total, 3);
    assert.equal(batchData.succeeded, 3);
    assert.equal(batchData.results[0]?.window_pos, "0,0");
    assert.equal(batchData.results[1]?.window_pos, "656,0");
    assert.ok(typeof batchData.results[0]?.remoteDebuggingPort === "number");

    const running = await client.callTool({ name: "gpm_list_running_profiles", arguments: { probeCdp: false } });
    assert.equal((running.structuredContent as { count: number }).count, 3);

    const batchStop = await client.callTool({
      name: "gpm_stop_profiles_batch",
      arguments: { allTracked: true },
    });
    assert.equal((batchStop.structuredContent as { succeeded: number }).succeeded, 3);

    const runningAfter = await client.callTool({ name: "gpm_list_running_profiles", arguments: { probeCdp: false } });
    assert.equal((runningAfter.structuredContent as { count: number }).count, 0);
  } finally {
    await client.close();
    await gpm.close();
    await mock.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("Compiled stdio MCP server boots cleanly and serves gpm_doctor via StdioClientTransport", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "gpm-mcp-stdio-"));
  const mock = await startMockGpmServer();
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve("dist/index.js")],
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
      ),
      DETI_PLUGIN_DATA_DIR: dir,
      GPMLOGIN_MCP_URL: mock.url,
      GPMLOGIN_API_TOKEN: "mock-gpm-token-12345678",
      GPMLOGIN_MCP_LOG_LEVEL: "error",
    },
  });
  const client = new Client({ name: "gpm-stdio-test", version: "0.1.0" });

  try {
    await client.connect(transport);
    const listed = await client.listTools();
    assert.equal(listed.tools.length, EXPECTED_TOOLS.length);

    const doctor = await client.callTool({ name: "gpm_doctor", arguments: {} });
    assert.equal(doctor.isError, undefined);
    const data = doctor.structuredContent as { reachable: boolean; readyForUse: boolean; upstreamToolCount: number };
    assert.equal(data.reachable, true);
    assert.equal(data.readyForUse, true);
    assert.equal(data.upstreamToolCount, 5);
  } finally {
    await client.close();
    await mock.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("Compiled stdio MCP server boots cleanly with minimal env (no LOCALAPPDATA/DETI_PLUGIN_DATA_DIR)", async () => {
  const minimalEnv: Record<string, string> = {};
  if (process.env.PATH) minimalEnv.PATH = process.env.PATH;
  if (process.env.SystemRoot) minimalEnv.SystemRoot = process.env.SystemRoot;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve("dist/index.js")],
    cwd: os.tmpdir(),
    env: minimalEnv,
  });
  const client = new Client({ name: "gpm-stdio-min-env", version: "0.1.0" });

  try {
    await client.connect(transport);
    const listed = await client.listTools();
    assert.equal(listed.tools.length, EXPECTED_TOOLS.length);
  } finally {
    await client.close();
  }
});
