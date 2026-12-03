import { INSTANCE_ID_PATTERN } from "../config/constants.js";
import { GpmError } from "./errors.js";

export function validateInstanceId(raw: string): string {
  const trimmed = raw.trim();
  if (!INSTANCE_ID_PATTERN.test(trimmed)) {
    throw new GpmError(
      "validation_error",
      "Invalid instanceId. Use 1-48 alphanumeric, dot, dash, or underscore characters starting with a letter or digit.",
    );
  }
  return trimmed;
}

export function validateMcpUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new GpmError("validation_error", "Invalid GPMLogin MCP URL. Expected http:// or https:// URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new GpmError("validation_error", "GPMLogin MCP URL must use http:// or https://.");
  }
  return trimmed;
}

export function validateRequiredId(raw: string, fieldName: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new GpmError("validation_error", `Missing required ${fieldName}.`);
  }
  return trimmed;
}

export function normalizeToken(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim().replace(/^Bearer\s+/i, "").trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function computeTilePosition(
  index: number,
  options: {
    columns: number;
    width: number;
    height: number;
    startX: number;
    startY: number;
    gapX: number;
    gapY: number;
  },
): { window_pos: string; window_size: string } {
  const col = index % options.columns;
  const row = Math.floor(index / options.columns);
  const x = options.startX + col * (options.width + options.gapX);
  const y = options.startY + row * (options.height + options.gapY);
  return {
    window_pos: `${x},${y}`,
    window_size: `${options.width},${options.height}`,
  };
}
