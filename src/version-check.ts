import { logger } from "./logger.ts";

const log = logger.child("version");

const VERSION = "0.1.0";
const CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 min

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  checkedAt: number;
}

let updateInfo: UpdateInfo = {
  currentVersion: VERSION,
  latestVersion: null,
  updateAvailable: false,
  checkedAt: 0,
};

function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export async function checkVersion(): Promise<void> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    const response = await fetch("https://registry.npmjs.org/pi-opencode-go-rotator/latest", {
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!response.ok) return;
    const data = (await response.json()) as { version?: string };
    if (data.version) {
      updateInfo.latestVersion = data.version;
      updateInfo.updateAvailable = compareVersions(data.version, VERSION) > 0;
    }
  } catch {
    // network fail, silent
  }
  updateInfo.checkedAt = Date.now();
  if (updateInfo.updateAvailable) {
    log.info(`update available: ${updateInfo.latestVersion} (current: ${VERSION})`);
  }
}

export function getUpdateInfo(): UpdateInfo {
  return { ...updateInfo };
}

export function startVersionChecker(): void {
  checkVersion();
  setInterval(checkVersion, CHECK_INTERVAL_MS).unref();
}
