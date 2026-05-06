import type { TokenUsage } from "./types.ts";

export const emptyUsage: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

function numberFrom(obj: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return 0;
}

export function extractUsageFromJson(value: unknown): TokenUsage {
  if (!value || typeof value !== "object") return { ...emptyUsage };
  const root = value as Record<string, unknown>;
  const usage = (root.usage && typeof root.usage === "object" ? root.usage : root) as Record<string, unknown>;
  const details = usage.input_tokens_details && typeof usage.input_tokens_details === "object"
    ? usage.input_tokens_details as Record<string, unknown>
    : {};
  return {
    inputTokens: numberFrom(usage, ["prompt_tokens", "input_tokens", "promptTokenCount"]),
    outputTokens: numberFrom(usage, ["completion_tokens", "output_tokens", "candidatesTokenCount"]),
    cacheReadTokens: numberFrom(usage, ["cache_read_tokens", "cached_tokens", "cacheReadTokens"]) || numberFrom(details, ["cached_tokens", "cache_read_tokens"]),
    cacheWriteTokens: numberFrom(usage, ["cache_write_tokens", "cacheWriteTokens"]),
  };
}

export function extractUsageFromText(text: string): TokenUsage {
  let total = { ...emptyUsage };
  const jsonCandidates = text
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.startsWith("data:") ? line.slice(5).trim() : line)
    .filter((line) => line && line !== "[DONE]");

  for (const candidate of jsonCandidates) {
    try {
      const usage = extractUsageFromJson(JSON.parse(candidate));
      if (usage.inputTokens || usage.outputTokens || usage.cacheReadTokens || usage.cacheWriteTokens) total = usage;
    } catch {}
  }

  if (total.inputTokens || total.outputTokens || total.cacheReadTokens || total.cacheWriteTokens) return total;
  try { return extractUsageFromJson(JSON.parse(text)); } catch { return total; }
}
