import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getConfigDir } from "./paths.ts";

export interface Notification {
  id: string;
  type: "info" | "warning" | "critical";
  title: string;
  message: string;
  createdAt: number;
  actionUrl?: string | null;
  actionLabel?: string | null;
  minVersion?: string | null;
  maxVersion?: string | null;
  expiresAt?: number | null;
}

const NOTIFICATIONS_PATH = `${getConfigDir()}/notifications.json`;

let cache: Notification[] | null = null;
let cacheAt = 0;

function load(): Notification[] {
  const now = Date.now();
  if (cache && now - cacheAt < 30_000) return cache;
  if (!existsSync(NOTIFICATIONS_PATH)) { cache = []; cacheAt = now; return []; }
  try {
    cache = JSON.parse(readFileSync(NOTIFICATIONS_PATH, "utf-8")) as Notification[];
  } catch { cache = []; }
  cacheAt = now;
  return cache;
}

function save(notifications: Notification[]): void {
  mkdirSync(dirname(NOTIFICATIONS_PATH), { recursive: true });
  writeFileSync(NOTIFICATIONS_PATH, JSON.stringify(notifications, null, 2) + "\n");
  cache = notifications;
  cacheAt = Date.now();
}

export function getActiveNotifications(version?: string): Notification[] {
  const now = Date.now();
  return load()
    .filter((n) => !n.expiresAt || n.expiresAt > now)
    .filter((n) => {
      if (!version) return true;
      if (n.minVersion && compareVersions(version, n.minVersion) < 0) return false;
      if (n.maxVersion && compareVersions(version, n.maxVersion) > 0) return false;
      return true;
    });
}

export function getAllNotifications(): Notification[] {
  return load();
}

export function upsertNotification(n: Notification): Notification[] {
  const notifications = load();
  const idx = notifications.findIndex((x) => x.id === n.id);
  if (idx >= 0) notifications[idx] = n;
  else notifications.push(n);
  save(notifications);
  return notifications;
}

export function deleteNotification(id: string): Notification[] {
  const notifications = load().filter((n) => n.id !== id);
  save(notifications);
  return notifications;
}

function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return 1;
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return -1;
  }
  return 0;
}
