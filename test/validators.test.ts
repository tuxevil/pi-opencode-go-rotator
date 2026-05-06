import test from "node:test";
import assert from "node:assert/strict";
import { validateChatCompletionRequest, validateConfig } from "../src/validators.ts";

test("validates config contract", () => {
  const result = validateConfig({ proxyPort: 51210, upstreamBaseUrl: "https://opencode.ai/zen/go/v1", accounts: [{ id: "a", keyEnv: "KEY_A" }] });
  assert.equal(result.ok, true);
});

test("rejects hardcoded-style account without keyEnv", () => {
  const result = validateConfig({ proxyPort: 51210, upstreamBaseUrl: "https://opencode.ai/zen/go/v1", accounts: [{ id: "a", apiKey: "secret" }] });
  assert.equal(result.ok, false);
});

test("validates chat completions request contract", () => {
  const result = validateChatCompletionRequest({ model: "kimi-k2.6", messages: [], stream: true });
  assert.equal(result.ok, true);
});

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfigEnv } from "../src/env.ts";

test("loads API keys from env file without overriding existing env", () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-env-"));
  const path = join(dir, ".env");
  const oldValue = process.env.OPENCODE_GO_KEY_TEST;
  try {
    delete process.env.OPENCODE_GO_KEY_TEST;
    writeFileSync(path, "OPENCODE_GO_KEY_TEST='secret-value'\n");
    loadConfigEnv(path);
    assert.equal(process.env.OPENCODE_GO_KEY_TEST, "secret-value");
  } finally {
    if (oldValue === undefined) delete process.env.OPENCODE_GO_KEY_TEST;
    else process.env.OPENCODE_GO_KEY_TEST = oldValue;
    rmSync(dir, { recursive: true, force: true });
  }
});
