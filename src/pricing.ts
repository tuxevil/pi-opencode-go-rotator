import type { TokenUsage } from "./types.ts";

export interface ModelPricing {
  inputPer1M: number;
  outputPer1M: number;
  cacheReadPer1M: number;
  cacheWritePer1M: number;
  source: "official" | "derived" | "derived-from-usage" | "unknown" | "unknown-needs-calibration" | "official-needs-calibration";
}

export const MODEL_PRICING: Record<string, ModelPricing> = {
  // Calibrated from 143 OpenCode Go usage data points (median $/1M rate)
  "deepseek-v4-flash": { inputPer1M: 0.015, outputPer1M: 0.015, cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "deepseek-v4-pro":   { inputPer1M: 0.025, outputPer1M: 0.025, cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "glm-5":             { inputPer1M: 0.91,  outputPer1M: 0.91,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "glm-5.1":           { inputPer1M: 0.46,  outputPer1M: 0.46,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "kimi-k2.5":         { inputPer1M: 0.61,  outputPer1M: 0.61,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "kimi-k2.6":         { inputPer1M: 0.34,  outputPer1M: 0.34,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "mimo-v2-omni":      { inputPer1M: 0.39,  outputPer1M: 0.39,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "mimo-v2-pro":       { inputPer1M: 0.96,  outputPer1M: 0.96,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "mimo-v2.5":         { inputPer1M: 0.16,  outputPer1M: 0.16,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "mimo-v2.5-pro":     { inputPer1M: 0.97,  outputPer1M: 0.97,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "minimax-m2.7":      { inputPer1M: 0.31,  outputPer1M: 0.31,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "minimax-m2.5":      { inputPer1M: 0.31,  outputPer1M: 0.31,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "qwen3.5-plus":      { inputPer1M: 0.26,  outputPer1M: 0.26,  cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
  "qwen3.6-plus":      { inputPer1M: 0.084, outputPer1M: 0.084, cacheReadPer1M: 0, cacheWritePer1M: 0, source: "derived-from-usage" },
};

// Models using Anthropic Messages API on OpenCode Go (endpoint /v1/messages)
const ANTHROPIC_MODELS = new Set(["minimax-m2.7", "minimax-m2.5"]);

export function isAnthropicModel(model: string): boolean {
  return ANTHROPIC_MODELS.has(normalizeModelId(model));
}

export function normalizeModelId(model: string): string {
  return model.toLowerCase().replace(/^opencode-go\//, "").trim();
}

export function getPricing(model: string): ModelPricing {
  return MODEL_PRICING[normalizeModelId(model)] ?? { inputPer1M: 0, outputPer1M: 0, cacheReadPer1M: 0, cacheWritePer1M: 0, source: "unknown" };
}

export function estimateUsd(model: string, usage: TokenUsage): number {
  const p = getPricing(model);
  return (
    usage.inputTokens * p.inputPer1M +
    usage.outputTokens * p.outputPer1M +
    usage.cacheReadTokens * p.cacheReadPer1M +
    usage.cacheWriteTokens * p.cacheWritePer1M
  ) / 1_000_000;
}
