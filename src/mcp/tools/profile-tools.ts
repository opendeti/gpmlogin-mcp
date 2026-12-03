import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { MAX_BATCH_CONCURRENCY, MAX_BATCH_PROFILES } from "../../config/constants.js";
import type { GpmService } from "../../gpm/gpm-service.js";
import {
  envelopeOutputSchema,
  errorResult,
  optionalInstanceIdSchema,
  paginationFields,
  profileMutationFields,
  structuredOk,
} from "../schemas.js";

function buildProfilePayload(
  fields: Record<string, unknown>,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...(extra ?? {}) };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      payload[key] = value;
    }
  }
  return payload;
}

export function registerProfileTools(server: McpServer, gpm: GpmService): void {
  server.registerTool(
    "gpm_list_profiles",
    {
      title: "List GPMLogin Profiles",
      description:
        "List GPMLogin antidetect browser profiles (paginated, without full fingerprint). Returns { current_page, per_page, total, last_page, data }.",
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
        const result = await gpm.callUpstreamTool("list_profiles", params, {
          ...(instanceId ? { instanceId } : {}),
        });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_get_profile",
    {
      title: "Get GPMLogin Profile",
      description: "Get a single GPMLogin browser profile by ID, including its full fingerprint configuration.",
      inputSchema: {
        id: z.string().min(1).describe("Profile ID."),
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
        const result = await gpm.callUpstreamTool("get_profile", { id }, { ...(instanceId ? { instanceId } : {}) });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_create_profile",
    {
      title: "Create GPMLogin Profile",
      description:
        "Create a GPMLogin browser profile. Only 'name' is required; omitted fields use defaults with randomized fingerprint. Call gpm_list_browser_versions before setting browser_version.",
      inputSchema: {
        name: z.string().min(1).describe("Profile name."),
        ...profileMutationFields,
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
    async ({ instanceId, extra, ...fields }) => {
      try {
        const result = await gpm.callUpstreamTool(
          "create_profile",
          buildProfilePayload(fields, extra),
          { ...(instanceId ? { instanceId } : {}) },
        );
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_update_profile",
    {
      title: "Update GPMLogin Profile",
      description:
        "Partially update an existing GPMLogin profile. Omitted fields keep current values; pass raw_proxy='' to clear proxy.",
      inputSchema: {
        id: z.string().min(1).describe("Profile ID."),
        name: z.string().min(1).optional().describe("New profile name."),
        ...profileMutationFields,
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
    async ({ instanceId, extra, ...fields }) => {
      try {
        const result = await gpm.callUpstreamTool(
          "update_profile",
          buildProfilePayload(fields, extra),
          { ...(instanceId ? { instanceId } : {}) },
        );
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_delete_profile",
    {
      title: "Delete GPMLogin Profile",
      description:
        "Delete a GPMLogin profile. mode='soft' (default) moves it to trash (recoverable); mode='hard' permanently deletes profile and on-disk data and requires confirmHardDelete=true.",
      inputSchema: {
        id: z.string().min(1).describe("Profile ID."),
        mode: z.enum(["soft", "hard"]).default("soft").describe("soft = move to trash (default), hard = permanent delete."),
        confirmHardDelete: z
          .boolean()
          .default(false)
          .describe("Must be true when mode='hard' after explicit user confirmation."),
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
    async ({ id, mode, confirmHardDelete, instanceId }) => {
      try {
        const result = await gpm.deleteProfile({
          id,
          mode,
          confirmHardDelete,
          ...(instanceId ? { instanceId } : {}),
        });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_start_profile",
    {
      title: "Start GPMLogin Profile Browser",
      description:
        "Launch a GPMLogin profile browser. Returns remote_debugging_port and websocket_debugging_url for Playwright/Puppeteer connectOverCDP (Chromium only; Firefox profiles do not expose CDP).",
      inputSchema: {
        id: z.string().min(1).describe("Profile ID."),
        remote_debugging_port: z
          .number()
          .int()
          .min(1)
          .max(65535)
          .optional()
          .describe("Fixed remote debugging port; omit to auto-pick a free port."),
        window_scale: z.number().min(0.1).max(3).optional().describe("Window scale factor, e.g. 0.8."),
        window_pos: z.string().optional().describe("Window position 'x,y', e.g. '100,100'."),
        window_size: z.string().optional().describe("Window size 'width,height', e.g. '1280,720'."),
        skip_proxy_check: z
          .boolean()
          .optional()
          .describe("Set true to skip pre-launch proxy check (faster startup)."),
        addition_args: z.string().optional().describe("Extra Chromium CLI args, e.g. '--mute-audio'."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema.extend({
        profileId: z.string(),
        remoteDebuggingPort: z.number().int().optional(),
        websocketDebuggingUrl: z.string().optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({
      id,
      remote_debugging_port,
      window_scale,
      window_pos,
      window_size,
      skip_proxy_check,
      addition_args,
      instanceId,
    }) => {
      try {
        const result = await gpm.startProfile({
          id,
          ...(remote_debugging_port !== undefined ? { remote_debugging_port } : {}),
          ...(window_scale !== undefined ? { window_scale } : {}),
          ...(window_pos !== undefined ? { window_pos } : {}),
          ...(window_size !== undefined ? { window_size } : {}),
          ...(skip_proxy_check !== undefined ? { skip_proxy_check } : {}),
          ...(addition_args !== undefined ? { addition_args } : {}),
          ...(instanceId ? { instanceId } : {}),
        });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_stop_profile",
    {
      title: "Stop GPMLogin Profile Browser",
      description: "Close the running browser of a GPMLogin profile.",
      inputSchema: {
        id: z.string().min(1).describe("Profile ID."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: envelopeOutputSchema.extend({
        profileId: z.string(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ id, instanceId }) => {
      try {
        const result = await gpm.stopProfile({ id, ...(instanceId ? { instanceId } : {}) });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_list_browser_versions",
    {
      title: "List Supported Browser Core Versions",
      description: "List supported Chromium and Firefox core versions installed/available in GPMLogin.",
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
        const result = await gpm.callUpstreamTool("list_browser_versions", {}, {
          ...(instanceId ? { instanceId } : {}),
        });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_start_profiles_batch",
    {
      title: "Start Multiple GPMLogin Profiles Concurrently",
      description:
        "Launch multiple GPMLogin profiles in parallel with bounded concurrency and optional automatic window grid tiling, returning CDP endpoints for each profile.",
      inputSchema: {
        profileIds: z
          .array(z.string().min(1))
          .min(1)
          .max(MAX_BATCH_PROFILES)
          .describe("List of GPMLogin profile IDs to start concurrently."),
        concurrency: z
          .number()
          .int()
          .min(1)
          .max(MAX_BATCH_CONCURRENCY)
          .default(4)
          .describe("Maximum number of profiles started simultaneously (default 4)."),
        window_scale: z.number().min(0.1).max(3).optional().describe("Optional window scale applied to all profiles."),
        skip_proxy_check: z.boolean().optional().describe("Set true to skip pre-launch proxy check."),
        addition_args: z.string().optional().describe("Extra Chromium CLI args for all profiles."),
        tileLayout: z
          .object({
            columns: z.number().int().min(1).max(8).optional(),
            width: z.number().int().min(320).max(3840).optional(),
            height: z.number().int().min(240).max(2160).optional(),
            startX: z.number().int().optional(),
            startY: z.number().int().optional(),
            gapX: z.number().int().min(0).optional(),
            gapY: z.number().int().min(0).optional(),
          })
          .optional()
          .describe("Optional automatic window tiling grid (auto-computes window_pos and window_size per profile)."),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: z.object({
        ok: z.boolean(),
        instanceId: z.string(),
        total: z.number().int(),
        succeeded: z.number().int(),
        failed: z.number().int(),
        concurrency: z.number().int(),
        results: z.array(
          z.object({
            profileId: z.string(),
            ok: z.boolean(),
            remoteDebuggingPort: z.number().int().optional(),
            websocketDebuggingUrl: z.string().optional(),
            window_pos: z.string().optional(),
            window_size: z.string().optional(),
            data: z.unknown().optional(),
            error: z.string().optional(),
          }),
        ),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ profileIds, concurrency, window_scale, skip_proxy_check, addition_args, tileLayout, instanceId }) => {
      try {
        const cleanTileLayout = tileLayout
          ? {
              ...(tileLayout.columns !== undefined ? { columns: tileLayout.columns } : {}),
              ...(tileLayout.width !== undefined ? { width: tileLayout.width } : {}),
              ...(tileLayout.height !== undefined ? { height: tileLayout.height } : {}),
              ...(tileLayout.startX !== undefined ? { startX: tileLayout.startX } : {}),
              ...(tileLayout.startY !== undefined ? { startY: tileLayout.startY } : {}),
              ...(tileLayout.gapX !== undefined ? { gapX: tileLayout.gapX } : {}),
              ...(tileLayout.gapY !== undefined ? { gapY: tileLayout.gapY } : {}),
            }
          : undefined;
        const result = await gpm.startProfilesBatch({
          profileIds,
          concurrency,
          ...(window_scale !== undefined ? { window_scale } : {}),
          ...(skip_proxy_check !== undefined ? { skip_proxy_check } : {}),
          ...(addition_args !== undefined ? { addition_args } : {}),
          ...(cleanTileLayout ? { tileLayout: cleanTileLayout } : {}),
          ...(instanceId ? { instanceId } : {}),
        });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_stop_profiles_batch",
    {
      title: "Stop Multiple GPMLogin Profiles Concurrently",
      description:
        "Close multiple running GPMLogin profiles in parallel, or set allTracked=true to close all profiles started in this MCP session.",
      inputSchema: {
        profileIds: z
          .array(z.string().min(1))
          .max(MAX_BATCH_PROFILES)
          .optional()
          .describe("Profile IDs to stop (omit when allTracked=true)."),
        allTracked: z
          .boolean()
          .default(false)
          .describe("Set true to stop every profile currently tracked as started on the target instance."),
        concurrency: z.number().int().min(1).max(MAX_BATCH_CONCURRENCY).default(4),
        instanceId: optionalInstanceIdSchema,
      },
      outputSchema: z.object({
        ok: z.boolean(),
        instanceId: z.string(),
        total: z.number().int(),
        succeeded: z.number().int(),
        failed: z.number().int(),
        results: z.array(
          z.object({
            profileId: z.string(),
            ok: z.boolean(),
            error: z.string().optional(),
          }),
        ),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ profileIds, allTracked, concurrency, instanceId }) => {
      try {
        const result = await gpm.stopProfilesBatch({
          ...(profileIds ? { profileIds } : {}),
          allTracked,
          concurrency,
          ...(instanceId ? { instanceId } : {}),
        });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "gpm_list_running_profiles",
    {
      title: "List Tracked Running GPMLogin Profiles",
      description:
        "List GPMLogin profiles started in this MCP session along with their CDP ports/WebSocket URLs, optionally probing local CDP endpoints to check liveness.",
      inputSchema: {
        instanceId: optionalInstanceIdSchema,
        probeCdp: z
          .boolean()
          .default(false)
          .describe("Set true to probe localhost CDP /json/version for each tracked profile."),
      },
      outputSchema: z.object({
        count: z.number().int(),
        profiles: z.array(
          z.object({
            instanceId: z.string(),
            profileId: z.string(),
            remoteDebuggingPort: z.number().int().optional(),
            websocketDebuggingUrl: z.string().optional(),
            startedAt: z.string(),
            cdpAlive: z.boolean().optional(),
            browserVersion: z.string().optional(),
          }),
        ),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ instanceId, probeCdp }) => {
      try {
        const result = await gpm.listRunningProfiles({
          ...(instanceId ? { instanceId } : {}),
          probeCdp,
        });
        return structuredOk({ ...result });
      } catch (error) {
        return errorResult(error);
      }
    },
  );
}
