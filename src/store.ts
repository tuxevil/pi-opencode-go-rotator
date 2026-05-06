import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getAccountsPath, getRequestHistoryPath, getStatePath } from "./paths.ts";
import { validateConfig } from "./validators.ts";
import type { AccountState, Config, PersistedState, RequestLogEntry, UsageWindow } from "./types.ts";

export function defaultWindow(now = Date.now()): UsageWindow {
  return { periodStart: now, requests: 0, estimatedUsd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}

export function defaultAccountState(id: string, now = Date.now()): AccountState {
  return {
    id,
    totalRequests: 0,
    totalEstimatedUsd: 0,
    cooldownUntil: 0,
    lastUsed: 0,
    lastError: null,
    consecutiveErrors: 0,
    inFlight: 0,
    windows: { fiveHour: defaultWindow(now), week: defaultWindow(now), month: defaultWindow(now) },
  };
}

export function loadConfig(path = getAccountsPath()): Config {
  const raw = readFileSync(path, "utf-8");
  const parsed: unknown = JSON.parse(raw);
  const validation = validateConfig(parsed);
  if (!validation.ok) throw new Error(`Invalid config ${path}: ${validation.errors.join("; ")}`);
  return validation.value;
}

export function writeExampleConfig(path = getAccountsPath()): void {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path)) return;
  writeFileSync(path, JSON.stringify({
    proxyPort: 51210,
    upstreamBaseUrl: "https://opencode.ai/zen/go/v1",
    accounts: [
      { id: "opencode-go-1", label: "OpenCode Go Account 1", keyEnv: "OPENCODE_GO_KEY_1" },
      { id: "opencode-go-2", label: "OpenCode Go Account 2", keyEnv: "OPENCODE_GO_KEY_2" },
    ],
    rotation: { maxConcurrentRequestsPerAccount: 1, cooldownMs: 300000, budgetGuardPercent: 95 },
  }, null, 2) + "\n");
}

export function loadState(config: Config, path = getStatePath()): PersistedState {
  const now = Date.now();
  let state: PersistedState = { accounts: {}, requestLog: [], startedAt: now };
  if (existsSync(path)) {
    try { state = JSON.parse(readFileSync(path, "utf-8")) as PersistedState; } catch { state = { accounts: {}, requestLog: [], startedAt: now }; }
  }
  for (const account of config.accounts) {
    const existing = state.accounts[account.id] ?? defaultAccountState(account.id, now);
    if (typeof existing.lastError === "string" && /AuthError|Invalid API key/i.test(existing.lastError)) {
      existing.cooldownUntil = 0;
    }
    const maxCooldownUntil = now + 30 * 60 * 1000;
    if (existing.cooldownUntil > maxCooldownUntil) {
      existing.cooldownUntil = maxCooldownUntil;
    }
    state.accounts[account.id] = existing;
  }
  return state;
}

export function saveState(state: PersistedState, path = getStatePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state, null, 2) + "\n");
}

export function appendRequestHistory(entry: RequestLogEntry, path = getRequestHistoryPath()): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(entry) + "\n", "utf-8");
}
