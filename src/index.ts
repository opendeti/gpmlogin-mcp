#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadRuntimeConfig } from "./config/env.js";
import { GpmService } from "./gpm/gpm-service.js";
import { StderrLogger } from "./infra/logger.js";
import { GpmStore } from "./infra/store.js";
import { createGpmMcpServer } from "./mcp/server.js";

const config = loadRuntimeConfig();
const logger = new StderrLogger(config.logLevel, "deti-gpmlogin-mcp");
const store = new GpmStore({
  dataDir: config.dataDir,
  ...(config.fallbackDataDir ? { fallbackDataDir: config.fallbackDataDir } : {}),
  defaultUrl: config.defaultUrl,
  ...(config.envToken ? { envToken: config.envToken } : {}),
});
await store.initialize();

const gpm = new GpmService({
  store,
  dataDirSource: config.dataDirSource,
  requestTimeoutMs: config.requestTimeoutMs,
  startTimeoutMs: config.startTimeoutMs,
  logger,
});

const server = createGpmMcpServer({ gpm });

let shuttingDown = false;
const shutdown = async (signal: string): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("Shutting down GPMLogin MCP server", { signal });
  await gpm.close();
  process.exit(0);
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

const transport = new StdioServerTransport();
transport.onclose = () => void shutdown("transport_close");
process.stdin.once("end", () => void shutdown("stdin_end"));
process.stdin.once("close", () => void shutdown("stdin_close"));

await server.connect(transport);
logger.info("GPMLogin MCP server ready", {
  dataDir: store.dataDir,
  dataDirSource: config.dataDirSource,
  defaultUrl: config.defaultUrl,
});
