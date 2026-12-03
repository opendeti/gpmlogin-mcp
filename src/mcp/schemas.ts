import { z } from "zod";
import { formatCleanErrorPayload } from "../domain/errors.js";

export const instanceIdSchema = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/)
  .describe("Local alias for a GPMLogin MCP instance (e.g. 'default', 'vps-us').");

export const optionalInstanceIdSchema = instanceIdSchema
  .optional()
  .describe("Optional GPMLogin instance ID. Omit to use the active default instance.");

export const paginationFields = {
  page: z.number().int().min(1).optional().describe("Page number, default 1."),
  page_size: z.number().int().min(1).max(200).optional().describe("Items per page, default 30."),
  search: z.string().optional().describe("Search keyword."),
  sort: z
    .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
    .optional()
    .describe("Sort order: 0 = newest first (default), 1 = oldest first, 2 = name A-Z, 3 = name Z-A."),
};

const enumIntOrNameSchema = z.union([z.number().int(), z.string()]);

export const profileMutationFields = {
  group_id: z.string().optional().describe("Group ID."),
  raw_proxy: z
    .string()
    .optional()
    .describe("Proxy string: ip:port, ip:port:user:pass, or with scheme http://, https://, socks5://. Empty string = no proxy."),
  browser_type: enumIntOrNameSchema.optional().describe("1 = Chromium (chrome), 2 = Firefox."),
  browser_version: z.string().optional().describe("Browser core version from gpm_list_browser_versions."),
  os_type: enumIntOrNameSchema
    .optional()
    .describe("1 = Windows, 2 = macOS Intel, 3 = macOS ARM, 4 = Linux, 5 = Android."),
  webrtc_mode: enumIntOrNameSchema
    .optional()
    .describe("1 = based on IP, 2 = fixed (requires fixed_webrtc_public_ip), 3 = real, 4 = disabled."),
  fixed_webrtc_public_ip: z.string().optional().describe("Public IP used when webrtc_mode = 2."),
  canvas_mode: enumIntOrNameSchema.optional().describe("1 = noise, 2 = real, 3 = block."),
  client_rect_mode: enumIntOrNameSchema.optional().describe("1 = noise, 2 = real."),
  webgl_image_mode: enumIntOrNameSchema.optional().describe("1 = noise, 2 = real."),
  webgl_metadata_mode: enumIntOrNameSchema.optional().describe("1 = masked, 2 = real."),
  audio_mode: enumIntOrNameSchema.optional().describe("1 = noise, 2 = real."),
  font_mode: enumIntOrNameSchema.optional().describe("1 = masked, 2 = real."),
  geolocation_mode: enumIntOrNameSchema.optional().describe("1 = allow, 2 = prompt, 3 = block."),
  timezone_base_on_ip: z.boolean().optional().describe("Derive timezone from proxy IP."),
  timezone: z.string().optional().describe("IANA timezone when timezone_base_on_ip = false, e.g. Asia/Ho_Chi_Minh."),
  is_language_base_on_ip: z.boolean().optional().describe("Derive language from proxy IP."),
  fixed_language: z.string().optional().describe("Language when is_language_base_on_ip = false, e.g. en, vi, zh."),
  custom_user_agent: z.string().optional().describe("Custom User-Agent string."),
  startup_urls: z.string().optional().describe("Startup URLs."),
  task_bar_title: z.string().optional().describe("Taskbar title."),
  note: z.string().optional().describe("Profile note."),
  extra: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Optional additional fingerprint or profile properties forwarded verbatim to GPMLogin."),
};

export const serverInfoOutputSchema = z.object({
  name: z.string(),
  title: z.string().optional(),
  version: z.string().optional(),
  protocolVersion: z.string().optional(),
  instructions: z.string().optional(),
});

export const publicInstanceOutputSchema = z.object({
  instanceId: z.string(),
  label: z.string().optional(),
  url: z.string(),
  tokenConfigured: z.boolean(),
  tokenPreview: z.string().optional(),
  isDefault: z.boolean(),
  source: z.enum(["store", "fallback_store", "env", "default_url"]),
  lastVerifiedAt: z.string().optional(),
  lastServerInfo: serverInfoOutputSchema.optional(),
});

export const envelopeOutputSchema = z.object({
  ok: z.boolean(),
  instanceId: z.string(),
  url: z.string(),
  tool: z.string(),
  message: z.string().optional(),
  data: z.unknown().optional(),
  rawText: z.string().optional(),
});

export function structuredOk<T extends Record<string, unknown>>(payload: T): {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: T;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

export function errorResult(error: unknown): {
  isError: true;
  content: Array<{ type: "text"; text: string }>;
} {
  const payload = formatCleanErrorPayload(error);
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}
