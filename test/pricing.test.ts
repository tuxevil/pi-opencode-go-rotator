import test from "node:test";
import assert from "node:assert/strict";
import { estimateUsd } from "../src/pricing.ts";

test("Kimi K2.6 median rate from 143 OpenCode Go data points", () => {
  // Median rate $0.34/1M. 56070 total tokens → $0.019 → ~3150 req/mes
  const usd = estimateUsd("kimi-k2.6", { inputTokens: 870+55_000, cacheReadTokens: 0, outputTokens: 200, cacheWriteTokens: 0 });
  const monthlyRequests = 60 / usd;
  assert.ok(monthlyRequests > 2500 && monthlyRequests < 4000, `expected ~3150, got ${monthlyRequests}`);
});

test("Qwen3.5 Plus median rate from OpenCode Go usage", () => {
  const usd = estimateUsd("qwen3.5-plus", { inputTokens: 47_431, cacheReadTokens: 0, outputTokens: 125, cacheWriteTokens: 0 });
  assert.ok(usd > 0.009 && usd < 0.016, `expected ~0.012, got ${usd}`);
});

test("DeepSeek V4 Flash median rate from OpenCode Go usage", () => {
  const usd = estimateUsd("deepseek-v4-flash", { inputTokens: 14_343, cacheReadTokens: 0, outputTokens: 427, cacheWriteTokens: 0 });
  assert.ok(usd > 0.00015 && usd < 0.0003, `got ${usd}`);
});

test("DeepSeek V4 Pro median rate from OpenCode Go usage", () => {
  // Median $0.025/1M, 204K tokens → ~$0.0051
  const usd = estimateUsd("deepseek-v4-pro", { inputTokens: 203_819, cacheReadTokens: 0, outputTokens: 181, cacheWriteTokens: 0 });
  assert.ok(usd > 0.0040 && usd < 0.0065, `expected ~0.0051, got ${usd}`);
  const usd2 = estimateUsd("deepseek-v4-pro", { inputTokens: 200_759, cacheReadTokens: 0, outputTokens: 2_643, cacheWriteTokens: 0 });
  assert.ok(usd2 > 0.0045 && usd2 < 0.0060, `expected ~0.0051, got ${usd2}`);
});
