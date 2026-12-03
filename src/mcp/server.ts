import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { GpmService } from "../gpm/gpm-service.js";
import { PACKAGE_VERSION, SERVER_NAME } from "../version.js";
import { GPM_AGENT_INSTRUCTIONS } from "./agent-contract.js";
import { registerInstanceTools } from "./tools/instance-tools.js";
import { registerProfileTools } from "./tools/profile-tools.js";
import { registerResourceTools } from "./tools/resource-tools.js";

export interface GpmMcpServerOptions {
  readonly gpm: GpmService;
}

export function createGpmMcpServer({ gpm }: GpmMcpServerOptions): McpServer {
  const server = new McpServer(
    {
      name: SERVER_NAME,
      version: PACKAGE_VERSION,
      description:
        "Deti's modular MCP server bridging GPMLogin Global v5.1+ native Streamable HTTP MCP API with multi-instance and concurrent profile support.",
    },
    {
      instructions: GPM_AGENT_INSTRUCTIONS,
    },
  );

  registerInstanceTools(server, gpm);
  registerProfileTools(server, gpm);
  registerResourceTools(server, gpm);

  return server;
}
