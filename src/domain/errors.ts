export type GpmErrorCode =
  | "not_configured"
  | "instance_not_found"
  | "auth_failed"
  | "connection_refused"
  | "timeout"
  | "upstream_error"
  | "validation_error"
  | "hard_delete_confirmation_required"
  | "store_error";

export interface GpmErrorOptions {
  readonly cause?: unknown;
  readonly retryable?: boolean;
  readonly details?: Record<string, unknown>;
}

export function redactSensitiveText(input: string): string {
  return input
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[REDACTED]")
    .replace(
      /((?:token|authorization|password|passwd|secret|api[_-]?key)["'\s:=]+)(?!Bearer\b)([^\s"',;}{]+)/gi,
      "$1[REDACTED]",
    )
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, "$1***:***@")
    .replace(/\b(\d{1,3}(?:\.\d{1,3}){3}:\d{2,5}):([^:\s"',;]+):([^:\s"',;]+)\b/g, "$1:***:***")
    .replace(/\b([0-9a-f]{32,})\b/gi, "[REDACTED_HEX]");
}

export function maskSecretPreview(secret: string | undefined): string | undefined {
  const trimmed = secret?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 8) return "****";
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export class GpmError extends Error {
  readonly code: GpmErrorCode;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(code: GpmErrorCode, message: string, options: GpmErrorOptions = {}) {
    super(redactSensitiveText(message), options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "GpmError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    if (options.details) {
      this.details = options.details;
    }
  }
}

export function toGpmError(error: unknown, fallbackCode: GpmErrorCode = "upstream_error"): GpmError {
  if (error instanceof GpmError) return error;
  if (error instanceof Error) {
    return new GpmError(fallbackCode, error.message || "Unexpected GPMLogin error", { cause: error });
  }
  return new GpmError(fallbackCode, String(error));
}

export function formatCleanErrorPayload(error: unknown): {
  error: {
    code: GpmErrorCode;
    message: string;
    retryable: boolean;
    details?: Record<string, unknown>;
  };
} {
  const gpmError = toGpmError(error);
  return {
    error: {
      code: gpmError.code,
      message: redactSensitiveText(gpmError.message),
      retryable: gpmError.retryable,
      ...(gpmError.details ? { details: gpmError.details } : {}),
    },
  };
}
