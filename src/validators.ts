import type { AccountConfig, Config, RotationConfig } from "./types.ts";

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function validateConfig(value: unknown): ValidationResult<Config> {
  const errors: string[] = [];
  if (!isRecord(value)) return { ok: false, errors: ["config must be an object"] };
  if (!Number.isInteger(value.proxyPort) || Number(value.proxyPort) <= 0) errors.push("proxyPort must be a positive integer");
  if (!isNonEmptyString(value.upstreamBaseUrl)) errors.push("upstreamBaseUrl must be a non-empty string");
  if (!Array.isArray(value.accounts) || value.accounts.length === 0) errors.push("accounts must be a non-empty array");
  const accounts: AccountConfig[] = [];
  if (Array.isArray(value.accounts)) {
    value.accounts.forEach((entry, i) => {
      if (!isRecord(entry)) { errors.push(`accounts[${i}] must be an object`); return; }
      if (!isNonEmptyString(entry.id)) errors.push(`accounts[${i}].id must be a non-empty string`);
      if (!isNonEmptyString(entry.keyEnv)) errors.push(`accounts[${i}].keyEnv must be a non-empty string`);
      if (entry.label !== undefined && typeof entry.label !== "string") errors.push(`accounts[${i}].label must be a string`);
      if (isNonEmptyString(entry.id) && isNonEmptyString(entry.keyEnv)) {
        accounts.push({ id: entry.id, keyEnv: entry.keyEnv, ...(typeof entry.label === "string" ? { label: entry.label } : {}) });
      }
    });
  }
  const ids = new Set<string>();
  for (const a of accounts) {
    if (ids.has(a.id)) errors.push(`duplicate account id: ${a.id}`);
    ids.add(a.id);
  }
  const rotation = validateRotation(value.rotation, errors);
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { proxyPort: Number(value.proxyPort), upstreamBaseUrl: String(value.upstreamBaseUrl), accounts, ...(rotation ? { rotation } : {}) } };
}

function validateRotation(value: unknown, errors: string[]): RotationConfig | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) { errors.push("rotation must be an object"); return undefined; }
  const out: RotationConfig = {};
  if (value.maxConcurrentRequestsPerAccount !== undefined) {
    if (!Number.isInteger(value.maxConcurrentRequestsPerAccount) || Number(value.maxConcurrentRequestsPerAccount) <= 0) errors.push("rotation.maxConcurrentRequestsPerAccount must be positive integer");
    else out.maxConcurrentRequestsPerAccount = Number(value.maxConcurrentRequestsPerAccount);
  }
  if (value.cooldownMs !== undefined) {
    if (!Number.isInteger(value.cooldownMs) || Number(value.cooldownMs) < 0) errors.push("rotation.cooldownMs must be non-negative integer");
    else out.cooldownMs = Number(value.cooldownMs);
  }
  if (value.budgetGuardPercent !== undefined) {
    const n = Number(value.budgetGuardPercent);
    if (!Number.isFinite(n) || n <= 0 || n > 100) errors.push("rotation.budgetGuardPercent must be > 0 and <= 100");
    else out.budgetGuardPercent = n;
  }
  return out;
}

export interface ChatCompletionRequest {
  model: string;
  messages: unknown[];
  stream?: boolean;
  [key: string]: unknown;
}

export function validateChatCompletionRequest(value: unknown): ValidationResult<ChatCompletionRequest> {
  const errors: string[] = [];
  if (!isRecord(value)) return { ok: false, errors: ["request body must be an object"] };
  if (!isNonEmptyString(value.model)) errors.push("model must be a non-empty string");
  if (!Array.isArray(value.messages)) errors.push("messages must be an array");
  if (value.stream !== undefined && typeof value.stream !== "boolean") errors.push("stream must be boolean when provided");
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: value as unknown as ChatCompletionRequest };
}
