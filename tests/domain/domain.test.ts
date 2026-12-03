import assert from "node:assert/strict";
import test from "node:test";
import { maskSecretPreview, redactSensitiveText } from "../../src/domain/errors.js";
import {
  computeTilePosition,
  normalizeToken,
  validateInstanceId,
  validateMcpUrl,
} from "../../src/domain/validation.js";
import { sanitizeLogContext } from "../../src/infra/logger.js";

test("redacts bearer tokens, hex tokens, and proxy credentials", () => {
  const sample =
    "Authorization: Bearer abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789 via http://alice:secretpass@1.2.3.4:8080 and 5.6.7.8:9090:bob:pass123";
  const cleaned = redactSensitiveText(sample);
  assert.doesNotMatch(cleaned, /abcdef0123456789/i);
  assert.doesNotMatch(cleaned, /secretpass/);
  assert.doesNotMatch(cleaned, /pass123/);
  assert.match(cleaned, /Bearer \[REDACTED\]/);
  assert.match(cleaned, /http:\/\/\*\*\*:\*\*\*@1\.2\.3\.4:8080/);
  assert.match(cleaned, /5\.6\.7\.8:9090:\*\*\*:\*\*\*/);
});

test("sanitizeLogContext redacts sensitive keys recursively", () => {
  const safe = sanitizeLogContext({
    url: "http://127.0.0.1:9495/mcp",
    token: "0123456789abcdef0123456789abcdef",
    nested: { raw_proxy: "1.2.3.4:8000:user:pass", ok: true },
  });
  assert.equal(safe?.token, "[REDACTED]");
  assert.equal((safe?.nested as { raw_proxy?: string }).raw_proxy, "[REDACTED]");
  assert.equal((safe?.nested as { ok?: boolean }).ok, true);
});

test("maskSecretPreview hides middle characters safely", () => {
  assert.equal(maskSecretPreview(undefined), undefined);
  assert.equal(maskSecretPreview("short"), "****");
  assert.equal(maskSecretPreview("abcdef0123456789fedcba9876543210"), "abcd...3210");
});

test("validates instanceId, MCP URL, Bearer token prefix, and tile grid geometry", () => {
  assert.equal(validateInstanceId("vps-us_01.local"), "vps-us_01.local");
  assert.throws(() => validateInstanceId("../bad"));
  assert.equal(validateMcpUrl("http://127.0.0.1:9495/mcp/"), "http://127.0.0.1:9495/mcp");
  assert.throws(() => validateMcpUrl("ftp://127.0.0.1/mcp"));
  assert.equal(normalizeToken("Bearer my-token-123"), "my-token-123");

  const p0 = computeTilePosition(0, { columns: 2, width: 600, height: 400, startX: 10, startY: 20, gapX: 15, gapY: 10 });
  const p3 = computeTilePosition(3, { columns: 2, width: 600, height: 400, startX: 10, startY: 20, gapX: 15, gapY: 10 });
  assert.deepEqual(p0, { window_pos: "10,20", window_size: "600,400" });
  assert.deepEqual(p3, { window_pos: "625,430", window_size: "600,400" });
});
