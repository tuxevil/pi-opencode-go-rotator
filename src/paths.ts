import { homedir } from "node:os";
import { join } from "node:path";

export function getConfigDir(): string {
  return process.env.PI_OPENCODE_GO_ROTATOR_DIR || join(homedir(), ".pi-opencode-go-rotator");
}

export function getAccountsPath(): string {
  return join(getConfigDir(), "accounts.json");
}

export function getStatePath(): string {
  return join(getConfigDir(), "state.json");
}

export function getRequestHistoryPath(): string {
  return join(getConfigDir(), "request-history.jsonl");
}
