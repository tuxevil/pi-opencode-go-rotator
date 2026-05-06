import { OPENCODE_GO_BUDGETS, type AccountStatus, type Config, type PersistedState, type RequestLogEntry, type RuntimeAccount, type TokenUsage, type UsageWindow } from "./types.ts";
import { appendRequestHistory, defaultAccountState, saveState } from "./store.ts";
import { logger } from "./logger.ts";

const log = logger.child("rotator");

export class OpencodeGoRotator {
  readonly config: Config;
  readonly state: PersistedState;
  private readonly accounts: RuntimeAccount[];
  private readonly statePath: string | undefined;

  constructor(config: Config, state: PersistedState, statePath?: string) {
    this.config = config;
    this.state = state;
    this.statePath = statePath;
    this.accounts = config.accounts.map((account) => {
      const apiKey = process.env[account.keyEnv];
      if (!apiKey) throw new Error(`Missing environment variable ${account.keyEnv} for account ${account.id}`);
      const accountState = state.accounts[account.id] ?? defaultAccountState(account.id);
      state.accounts[account.id] = accountState;
      return { config: account, apiKey, state: accountState };
    });
  }

  getAccountCount(): number { return this.accounts.length; }

  selectAccount(model: string): RuntimeAccount | null {
    const now = Date.now();
    this.rollWindows(now);
    // In-flight limit disabled until we understand OpenCode Go concurrency model.
    // const maxInFlight = this.config.rotation?.maxConcurrentRequestsPerAccount ?? 1;
    const guard = (this.config.rotation?.budgetGuardPercent ?? 95) / 100;
    const candidates = this.accounts.filter((account) => {
      // Clear stale cooldowns (safety belt if state.json already cleaned)
      if (account.state.cooldownUntil && now > account.state.cooldownUntil) account.state.cooldownUntil = 0;
      if (account.state.cooldownUntil > now) return false;
      // if (account.state.inFlight >= maxInFlight) return false;
      const used = this.windowFractions(account.state.windows);
      return used.fiveHour < guard && used.week < guard && used.month < guard;
    });
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => this.scoreAccount(b) - this.scoreAccount(a));
    const selected = candidates[0];
    if (!selected) return null;
    selected.state.inFlight += 1;
    log.debug(`selected ${selected.config.id} for ${model}`);
    this.persist();
    return selected;
  }

  finish(account: RuntimeAccount): void {
    account.state.inFlight = Math.max(0, account.state.inFlight - 1);
    this.persist();
  }

  recordSuccess(account: RuntimeAccount, model: string, statusCode: number, usage: TokenUsage, estimatedUsd: number, totalMs: number): void {
    const now = Date.now();
    this.rollWindows(now);
    account.state.totalRequests += 1;
    account.state.totalEstimatedUsd += estimatedUsd;
    account.state.lastUsed = now;
    account.state.lastError = null;
    account.state.consecutiveErrors = 0;
    for (const w of Object.values(account.state.windows)) this.addUsage(w, usage, estimatedUsd);
    this.pushRequestLog({ timestamp: now, accountId: account.config.id, model, statusCode, estimatedUsd, totalMs, ...usage });
    this.persist();
  }

  recordError(account: RuntimeAccount, model: string, statusCode: number, message: string, cooldownMs?: number, totalMs = 0): void {
    const now = Date.now();
    account.state.lastError = message.slice(0, 500);
    account.state.consecutiveErrors += 1;
    // 401 auth/model mismatch should not lock the whole account out; 429/403 may.
    if (statusCode !== 401 && cooldownMs && cooldownMs > 0) account.state.cooldownUntil = Math.max(account.state.cooldownUntil, now + cooldownMs);
    this.pushRequestLog({ timestamp: now, accountId: account.config.id, model, statusCode, estimatedUsd: 0, totalMs, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, error: message.slice(0, 500) });
    this.persist();
  }

  getStatus(): AccountStatus[] {
    const now = Date.now();
    this.rollWindows(now);
    return this.accounts.map((account) => {
      const fractions = this.windowFractions(account.state.windows);
      const cooldownRemainingMs = Math.max(0, account.state.cooldownUntil - now);
      const guard = (this.config.rotation?.budgetGuardPercent ?? 95) / 100;
      const budgetGuard = fractions.fiveHour >= guard || fractions.week >= guard || fractions.month >= guard;
      return {
        id: account.config.id,
        label: account.config.label ?? account.config.id,
        keyEnv: account.config.keyEnv,
        status: cooldownRemainingMs > 0 ? "cooldown" : account.state.inFlight > 0 ? "active" : budgetGuard ? "budget_guard" : account.state.consecutiveErrors > 0 ? "error" : "ready",
        cooldownRemainingMs,
        inFlight: account.state.inFlight,
        totalRequests: account.state.totalRequests,
        totalEstimatedUsd: roundUsd(account.state.totalEstimatedUsd),
        lastUsed: account.state.lastUsed,
        lastError: account.state.lastError,
        consecutiveErrors: account.state.consecutiveErrors,
        windows: account.state.windows,
        remaining: {
          fiveHourUsd: roundUsd(Math.max(0, OPENCODE_GO_BUDGETS.fiveHourUsd - account.state.windows.fiveHour.estimatedUsd)),
          weekUsd: roundUsd(Math.max(0, OPENCODE_GO_BUDGETS.weekUsd - account.state.windows.week.estimatedUsd)),
          monthUsd: roundUsd(Math.max(0, OPENCODE_GO_BUDGETS.monthUsd - account.state.windows.month.estimatedUsd)),
          bottleneckPercentRemaining: Math.round(Math.max(0, 1 - Math.max(fractions.fiveHour, fractions.week, fractions.month)) * 100),
        },
      } satisfies AccountStatus;
    });
  }

  getRequestLog(): RequestLogEntry[] { return this.state.requestLog.slice(-200).reverse(); }

  private scoreAccount(account: RuntimeAccount): number {
    const f = this.windowFractions(account.state.windows);
    return Math.min(1 - f.fiveHour, 1 - f.week, 1 - f.month) - account.state.consecutiveErrors * 0.05;
  }

  private windowFractions(windows: RuntimeAccount["state"]["windows"]): { fiveHour: number; week: number; month: number } {
    return {
      fiveHour: windows.fiveHour.estimatedUsd / OPENCODE_GO_BUDGETS.fiveHourUsd,
      week: windows.week.estimatedUsd / OPENCODE_GO_BUDGETS.weekUsd,
      month: windows.month.estimatedUsd / OPENCODE_GO_BUDGETS.monthUsd,
    };
  }

  private addUsage(window: UsageWindow, usage: TokenUsage, estimatedUsd: number): void {
    window.requests += 1;
    window.estimatedUsd = roundUsd(window.estimatedUsd + estimatedUsd);
    window.inputTokens += usage.inputTokens;
    window.outputTokens += usage.outputTokens;
    window.cacheReadTokens += usage.cacheReadTokens;
    window.cacheWriteTokens += usage.cacheWriteTokens;
  }

  private rollWindows(now: number): void {
    for (const account of this.accounts) {
      if (now - account.state.windows.fiveHour.periodStart >= OPENCODE_GO_BUDGETS.fiveHourMs) account.state.windows.fiveHour = resetWindow(now);
      if (now - account.state.windows.week.periodStart >= OPENCODE_GO_BUDGETS.weekMs) account.state.windows.week = resetWindow(now);
      if (now - account.state.windows.month.periodStart >= OPENCODE_GO_BUDGETS.monthMs) account.state.windows.month = resetWindow(now);
    }
  }

  private pushRequestLog(entry: RequestLogEntry): void {
    this.state.requestLog.push(entry);
    if (this.statePath) appendRequestHistory(entry);
    if (this.state.requestLog.length > 5000) this.state.requestLog.splice(0, this.state.requestLog.length - 5000);
  }

  private persist(): void {
    if (this.statePath) saveState(this.state, this.statePath);
  }
}

function resetWindow(now: number): UsageWindow {
  return { periodStart: now, requests: 0, estimatedUsd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}
