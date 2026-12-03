import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DEFAULT_GPMLOGIN_MCP_URL } from "../../config/constants.js";
import type { GpmService } from "../../gpm/gpm-service.js";
import {
  envelopeOutputSchema,
  errorResult,
  instanceIdSchema,
  optionalInstanceIdSchema,
  publicInstanceOutputSchema,
  serverInfoOutputSchema,
  structuredOk,
} from "../schemas.js";

export function registerInstanceTools(server: McpServer, gpm: GpmService): void {
  server.registerTool(
    "gpm_doctor",
    {
      title: "Run GPMLogin Plugin Diagnostics",
      description:
        "Inspect local environment health, configured GPMLogin MCP instances, active URL/token status (redacted), and live GPMLogin MCP connectivity + upstream tool count.",
      inputSchema: {
        instanceId: optionalInstanceIdSchema,
        verifyLive: z
          .boolean()
          .default(true)
          .describe("Set true (default) to probe live GPMLogin MCP initialize + tools/list."),
      },
      outputSchema: z.object({
        server: z.string(),
        version: z.string(),
        nodeVersion: z.string(),
        platform: z.string(),
        dataDir: z.string(),
        dataDirSource: z.string(),
        fallbackDataDir: z.string().optional(),
        configuredInstanceCount: z.number().int(),
        defaultInstanceId: z.string(),
        activeInstance: z.object({
          instanceId: z.string(),
          url: z.string(),
          source: z.string(),
          tokenConfigured: z.boolean(),
          tokenPreview: z.string().optional(),
        }),
        reachable: z.boolean(),
        readyForUse: z.boolean(),
        serverInfo: serverInfoOutputSchema.optional(),
        upstreamToolCount: z.number().int().optional(),
        trackedRunningProfiles: z.number().int(),
        error: z.object({ code: z.string(), message: z.string() }).optional(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ instanceId, verifyLive }) => {
      try {
        const report = await gpm.doctor({
          ...(instanceId ? { instanceId } : {}),
          verifyLive,
        });
        return structuredOk({ ...report });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_list_instances",
    {
      title: "List Configured GPMLogin Instances",
      description:
        "List all configured GPMLogin MCP instances/connections with masked token previews and active default indicator.",
      inputSchema: {},
      outputSchema: z.object({
        defaultInstanceId: z.string(),
        count: z.number().int(),
        instances: z.array(publicInstanceOutputSchema),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        const result = await gpm.listInstances();
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_instance_save",
    {
      title: "Save GPMLogin MCP Instance",
      description:
        "Add or update a GPMLogin MCP HTTP connection (URL and Bearer token) stored securely in the plugin data directory. Supports multiple GPMLogin hosts/ports.",
      inputSchema: {
        instanceId: instanceIdSchema
          .default("default")
          .describe("Local alias for this GPMLogin instance (default: 'default')."),
        url: z
          .string()
          .url()
          .default(DEFAULT_GPMLOGIN_MCP_URL)
          .describe("GPMLogin Streamable HTTP MCP endpoint URL (default: http://127.0.0.1:9495/mcp)."),
        token: z
          .string()
          .optional()
          .describe("GPMLogin API Bearer token (with or without 'Bearer ' prefix). Omit to keep existing saved token."),
        label: z.string().min(1).max(100).optional().describe("Optional display label for this instance."),
        setDefault: z.boolean().default(false).describe("Set true to make this instance the active default."),
        verifyLive: z
          .boolean()
          .default(true)
          .describe("Set true (default) to test the connection immediately after saving."),
      },
      outputSchema: z.object({
        saved: z.boolean(),
        instance: publicInstanceOutputSchema,
        liveCheck: z
          .object({
            reachable: z.boolean(),
            serverInfo: serverInfoOutputSchema.optional(),
            upstreamToolCount: z.number().int().optional(),
            error: z.string().optional(),
          })
          .optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ instanceId, url, token, label, setDefault, verifyLive }) => {
      try {
        const result = await gpm.saveInstance({
          instanceId,
          url,
          ...(token !== undefined ? { token } : {}),
          ...(label !== undefined ? { label } : {}),
          setDefault,
          verifyLive,
        });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_set_default_instance",
    {
      title: "Set Default GPMLogin Instance",
      description: "Switch the active default GPMLogin MCP instance used when instanceId is omitted.",
      inputSchema: {
        instanceId: instanceIdSchema,
      },
      outputSchema: z.object({
        defaultInstanceId: z.string(),
        instance: publicInstanceOutputSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ instanceId }) => {
      try {
        const result = await gpm.setDefaultInstance(instanceId);
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_instance_remove",
    {
      title: "Remove GPMLogin Instance",
      description: "Delete a saved GPMLogin MCP instance configuration from the plugin data directory.",
      inputSchema: {
        instanceId: instanceIdSchema,
      },
      outputSchema: z.object({
        removed: z.boolean(),
        instanceId: z.string(),
        defaultInstanceId: z.string(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ instanceId }) => {
      try {
        const result = await gpm.removeInstance(instanceId);
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_list_upstream_tools",
    {
      title: "List Upstream GPMLogin MCP Tools",
      description:
        "Query tools/list directly from the connected GPMLogin MCP server to discover all available upstream tools and schemas.",
      inputSchema: {
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: z.object({
        instanceId: z.string(),
        url: z.string(),
        serverInfo: serverInfoOutputSchema.optional(),
        count: z.number().int(),
        tools: z.array(
          z.object({
            name: z.string(),
            title: z.string().optional(),
            description: z.string().optional(),
            inputSchema: z.record(z.string(), z.unknown()).optional(),
            annotations: z.record(z.string(), z.unknown()).optional(),
          }),
        ),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ instanceId }) => {
      try {
        const result = await gpm.listUpstreamTools(instanceId);
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_call_raw",
    {
      title: "Call Upstream GPMLogin MCP Tool Directly",
      description:
        "Invoke any upstream GPMLogin MCP tool by exact name and JSON arguments (useful for newly added tools in future GPMLogin versions).",
      inputSchema: {
        toolName: z.string().min(1).describe("Exact upstream GPMLogin MCP tool name."),
        arguments: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("JSON arguments object passed directly to the upstream tool."),
        confirmHardDelete: z
          .boolean()
          .optional()
          .describe("Required as true if invoking delete_profile with mode='hard'."),
        timeoutMs: z.number().int().min(1_000).max(300_000).optional().describe("Optional per-call timeout in ms."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ toolName, arguments: args, confirmHardDelete, timeoutMs, instanceId }) => {
      try {
        const result = await gpm.callRaw({
          toolName,
          ...(args ? { arguments: args } : {}),
          ...(confirmHardDelete !== undefined ? { confirmHardDelete } : {}),
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
          ...(instanceId ? { instanceId } : {}),
        });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );
}
