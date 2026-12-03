import os from "node:os";
import path from "node:path";
import {
  DEFAULT_GPMLOGIN_MCP_URL,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_START_TIMEOUT_MS,
} from "./constants.js";

export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";
export type DataDirSource = "DETI_PLUGIN_DATA_DIR" | "GPMLOGIN_MCP_DATA_DIR" | "default";

export interface RuntimeConfig {
  readonly dataDir: string;
  readonly dataDirSource: DataDirSource;
  readonly fallbackDataDir?: string;
  readonly defaultUrl: string;
  readonly envToken?: string;
  readonly requestTimeoutMs: number;
  readonly startTimeoutMs: number;
  readonly logLevel: LogLevel;
}

export function resolveOsDefaultDataDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
): string {
  if (platform === "win32") {
    return path.join(env.LOCALAPPDATA ?? path.join(homeDir, "AppData", "Local"), "deti-gpmlogin-mcp");
  }
  if (platform === "darwin") {
    return path.join(homeDir, "Library", "Application Support", "deti-gpmlogin-mcp");
  }
  return path.join(env.XDG_DATA_HOME ?? path.join(homeDir, ".local", "share"), "deti-gpmlogin-mcp");
}

export function resolveDataDirSource(env: NodeJS.ProcessEnv = process.env): DataDirSource {
  if (env.DETI_PLUGIN_DATA_DIR?.trim()) return "DETI_PLUGIN_DATA_DIR";
  if (env.GPMLOGIN_MCP_DATA_DIR?.trim()) return "GPMLOGIN_MCP_DATA_DIR";
  return "default";
}

export function resolveDefaultDataDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
): string {
  if (env.DETI_PLUGIN_DATA_DIR?.trim()) {
    return path.resolve(env.DETI_PLUGIN_DATA_DIR.trim());
  }
  if (env.GPMLOGIN_MCP_DATA_DIR?.trim()) {
    return path.resolve(env.GPMLOGIN_MCP_DATA_DIR.trim());
  }
  return resolveOsDefaultDataDir(env, platform, homeDir);
}

export function parseLogLevel(raw: string | undefined): LogLevel {
  const normalized = raw?.trim().toLowerCase();
  if (
    normalized === "debug" ||
    normalized === "info" ||
    normalized === "warn" ||
    normalized === "error" ||
    normalized === "silent"
  ) {
    return normalized;
  }
  return "info";
}

export function parseTimeoutMs(raw: string | undefined, fallback: number, min = 1_000, max = 300_000): number {
  const parsed = Number.parseInt(raw?.trim() ?? "", 10);
  if (Number.isInteger(parsed) && parsed >= min && parsed <= max) {
    return parsed;
  }
  return fallback;
}

export function resolveMcpUrl(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_GPMLOGIN_MCP_URL;
  return trimmed.replace(/\/+$/, "");
}

function isInsideTmpDir(targetPath: string): boolean {
  const tmpRoot = path.resolve(os.tmpdir()).toLowerCase();
  const normalized = path.resolve(targetPath).toLowerCase();
  return normalized === tmpRoot || normalized.startsWith(`${tmpRoot}${path.sep}`);
}

export function loadRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const dataDir = resolveDefaultDataDir(env);
  const dataDirSource = resolveDataDirSource(env);
  const osDefaultDir = path.resolve(resolveOsDefaultDataDir(env));
  const envToken = env.GPMLOGIN_API_TOKEN?.trim() || env.GPMLOGIN_BEARER_TOKEN?.trim() || undefined;
  const fallbackDisabled = env.GPMLOGIN_MCP_FALLBACK_USER_CONFIG === "0" || env.GPMLOGIN_MCP_FALLBACK_USER_CONFIG === "false";
  const allowFallback =
    !fallbackDisabled &&
    dataDirSource === "DETI_PLUGIN_DATA_DIR" &&
    path.resolve(dataDir).toLowerCase() !== osDefaultDir.toLowerCase() &&
    !isInsideTmpDir(dataDir);

  return {
    dataDir,
    dataDirSource,
    ...(allowFallback ? { fallbackDataDir: osDefaultDir } : {}),
    defaultUrl: resolveMcpUrl(env.GPMLOGIN_MCP_URL),
    ...(envToken ? { envToken } : {}),
    requestTimeoutMs: parseTimeoutMs(env.GPMLOGIN_MCP_TIMEOUT_MS, DEFAULT_REQUEST_TIMEOUT_MS),
    startTimeoutMs: parseTimeoutMs(env.GPMLOGIN_MCP_START_TIMEOUT_MS, DEFAULT_START_TIMEOUT_MS),
    logLevel: parseLogLevel(env.GPMLOGIN_MCP_LOG_LEVEL),
  };
}
