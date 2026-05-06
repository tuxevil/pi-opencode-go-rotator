export interface AccountConfig {
  id: string;
  label?: string;
  keyEnv: string;
}

export interface RotationConfig {
  maxConcurrentRequestsPerAccount?: number;
  cooldownMs?: number;
  budgetGuardPercent?: number;
}

export interface Config {
  proxyPort: number;
  upstreamBaseUrl: string;
  accounts: AccountConfig[];
  rotation?: RotationConfig;
}

export interface UsageWindow {
  periodStart: number;
  requests: number;
  estimatedUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface AccountState {
  id: string;
  totalRequests: number;
  totalEstimatedUsd: number;
  cooldownUntil: number;
  lastUsed: number;
  lastError: string | null;
  consecutiveErrors: number;
  inFlight: number;
  windows: {
    fiveHour: UsageWindow;
    week: UsageWindow;
    month: UsageWindow;
  };
}

export interface PersistedState {
  accounts: Record<string, AccountState>;
  requestLog: RequestLogEntry[];
  startedAt: number;
}

export interface RuntimeAccount {
  config: AccountConfig;
  apiKey: string;
  state: AccountState;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface RequestLogEntry {
  timestamp: number;
  accountId: string;
  model: string;
  statusCode: number;
  estimatedUsd: number;
  totalMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  error?: string;
}

export interface StatusResponse {
  version: string;
  proxyPort: number;
  upstreamBaseUrl: string;
  uptimeSeconds: number;
  budgets: typeof OPENCODE_GO_BUDGETS;
  accounts: AccountStatus[];
  totals: {
    requests: number;
    estimatedUsd: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
  requestLog: RequestLogEntry[];
}

export interface AccountStatus {
  id: string;
  label: string;
  keyEnv: string;
  status: "ready" | "active" | "cooldown" | "budget_guard" | "error";
  cooldownRemainingMs: number;
  inFlight: number;
  totalRequests: number;
  totalEstimatedUsd: number;
  lastUsed: number;
  lastError: string | null;
  consecutiveErrors: number;
  windows: AccountState["windows"];
  remaining: {
    fiveHourUsd: number;
    weekUsd: number;
    monthUsd: number;
    bottleneckPercentRemaining: number;
  };
}

export const OPENCODE_GO_BUDGETS = {
  fiveHourUsd: 12,
  weekUsd: 30,
  monthUsd: 60,
  fiveHourMs: 5 * 60 * 60 * 1000,
  weekMs: 7 * 24 * 60 * 60 * 1000,
  monthMs: 30 * 24 * 60 * 60 * 1000,
} as const;
