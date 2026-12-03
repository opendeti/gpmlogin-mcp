import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { GpmService } from "../../gpm/gpm-service.js";
import {
  envelopeOutputSchema,
  errorResult,
  optionalInstanceIdSchema,
  paginationFields,
  structuredOk,
} from "../schemas.js";

export function registerResourceTools(server: McpServer, gpm: GpmService): void {
  // Groups
  server.registerTool(
    "gpm_list_groups",
    {
      title: "List GPMLogin Groups",
      description: "List GPMLogin profile groups (paginated).",
      inputSchema: {
        ...paginationFields,
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ instanceId, ...params }) => {
      try {
        const result = await gpm.callUpstreamTool("list_groups", params, { ...(instanceId ? { instanceId } : {}) });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_get_group",
    {
      title: "Get GPMLogin Group",
      description: "Get one GPMLogin group by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Group ID."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ id, instanceId }) => {
      try {
        const result = await gpm.callUpstreamTool("get_group", { id }, { ...(instanceId ? { instanceId } : {}) });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_create_group",
    {
      title: "Create GPMLogin Group",
      description: "Create a new GPMLogin profile group.",
      inputSchema: {
        name: z.string().min(1).describe("Group name."),
        sort_order: z.number().int().optional().describe("Optional display order."),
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
    async ({ name, sort_order, instanceId }) => {
      try {
        const result = await gpm.callUpstreamTool(
          "create_group",
          { name, sort_order },
          { ...(instanceId ? { instanceId } : {}) },
        );
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_update_group",
    {
      title: "Update GPMLogin Group",
      description: "Rename a GPMLogin group and optionally update its display order (sort_order applies when > 0).",
      inputSchema: {
        id: z.string().min(1).describe("Group ID."),
        name: z.string().min(1).describe("New group name."),
        sort_order: z.number().int().optional().describe("Display order (applied only when > 0)."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ id, name, sort_order, instanceId }) => {
      try {
        const result = await gpm.callUpstreamTool(
          "update_group",
          { id, name, sort_order },
          { ...(instanceId ? { instanceId } : {}) },
        );
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_delete_group",
    {
      title: "Delete GPMLogin Group",
      description: "Delete a GPMLogin profile group by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Group ID."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ id, instanceId }) => {
      try {
        const result = await gpm.callUpstreamTool("delete_group", { id }, { ...(instanceId ? { instanceId } : {}) });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  // Proxies
  server.registerTool(
    "gpm_list_proxies",
    {
      title: "List GPMLogin Proxies",
      description: "List saved proxies in GPMLogin (paginated).",
      inputSchema: {
        ...paginationFields,
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ instanceId, ...params }) => {
      try {
        const result = await gpm.callUpstreamTool("list_proxies", params, { ...(instanceId ? { instanceId } : {}) });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_get_proxy",
    {
      title: "Get GPMLogin Proxy",
      description: "Get one saved proxy in GPMLogin by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Proxy ID."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ id, instanceId }) => {
      try {
        const result = await gpm.callUpstreamTool("get_proxy", { id }, { ...(instanceId ? { instanceId } : {}) });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_create_proxy",
    {
      title: "Create GPMLogin Proxy",
      description: "Save a proxy in GPMLogin (ip:port, ip:port:user:pass, or http://, https://, socks5://).",
      inputSchema: {
        raw_proxy: z
          .string()
          .min(1)
          .describe("Proxy string: ip:port, ip:port:user:pass, or with scheme http://, https://, socks5://."),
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
    async ({ raw_proxy, instanceId }) => {
      try {
        const result = await gpm.callUpstreamTool(
          "create_proxy",
          { raw_proxy },
          { ...(instanceId ? { instanceId } : {}) },
        );
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_update_proxy",
    {
      title: "Update GPMLogin Proxy",
      description: "Update a saved proxy in GPMLogin.",
      inputSchema: {
        id: z.string().min(1).describe("Proxy ID."),
        raw_proxy: z
          .string()
          .min(1)
          .describe("Updated proxy string: ip:port, ip:port:user:pass, or with scheme http://, https://, socks5://."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ id, raw_proxy, instanceId }) => {
      try {
        const result = await gpm.callUpstreamTool(
          "update_proxy",
          { id, raw_proxy },
          { ...(instanceId ? { instanceId } : {}) },
        );
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_delete_proxy",
    {
      title: "Delete GPMLogin Proxy",
      description: "Delete a saved proxy in GPMLogin by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Proxy ID."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ id, instanceId }) => {
      try {
        const result = await gpm.callUpstreamTool("delete_proxy", { id }, { ...(instanceId ? { instanceId } : {}) });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  // Extensions
  server.registerTool(
    "gpm_list_extensions",
    {
      title: "List GPMLogin Extensions",
      description: "List installed browser extensions in GPMLogin: [{ id, name, version, is_active }].",
      inputSchema: {
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ instanceId }) => {
      try {
        const result = await gpm.callUpstreamTool("list_extensions", {}, { ...(instanceId ? { instanceId } : {}) });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_set_extension_state",
    {
      title: "Enable or Disable GPMLogin Extension",
      description: "Enable or disable a GPMLogin browser extension globally or for specific profile groups.",
      inputSchema: {
        id: z.string().min(1).describe("Extension ID."),
        active: z.boolean().describe("true = enable, false = disable."),
        applied_group_ids: z
          .array(z.string().min(1))
          .optional()
          .describe("Only apply to these group IDs. Omit to apply globally."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ id, active, applied_group_ids, instanceId }) => {
      try {
        const result = await gpm.callUpstreamTool(
          "set_extension_state",
          { id, active, applied_group_ids },
          { ...(instanceId ? { instanceId } : {}) },
        );
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );
}
