import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { OPENCODE_GO_BUDGETS, type Config, type RuntimeAccount } from "./types.ts";
import { validateChatCompletionRequest } from "./validators.ts";
import { extractUsageFromText } from "./usage.ts";
import { estimateUsd } from "./pricing.ts";
import { OpencodeGoRotator } from "./rotator.ts";
import { serveDashboard, serveJson, buildStatusResponse } from "./dashboard.ts";
import { startVersionChecker, getUpdateInfo } from "./version-check.ts";
import { getActiveNotifications, getAllNotifications, upsertNotification, deleteNotification } from "./notifications.ts";
import { requireAdmin } from "./admin-auth.ts";
import { logger } from "./logger.ts";

const log = logger.child("proxy");
const VERSION = "0.1.0";
const DEFAULT_BODY_LIMIT = 25 * 1024 * 1024;

export interface StartOptions { startedAt?: number }

export function startServer(config: Config, rotator: OpencodeGoRotator, options: StartOptions = {}): Server {
  startVersionChecker();
  const startedAt = options.startedAt ?? Date.now();
  const server = createServer(async (req, res) => {
    try {
      const method = req.method?.toUpperCase() ?? "";
      const pathname = (req.url ?? "/").split("?")[0] ?? "/";
      if (method === "GET" && (pathname === "/" || pathname === "/dashboard")) return serveDashboard(res);
      if (method === "GET" && pathname === "/status") return serveJson(res, buildStatusResponse(VERSION, startedAt, config.proxyPort, config.upstreamBaseUrl, OPENCODE_GO_BUDGETS, rotator.getStatus(), rotator.getRequestLog(), getUpdateInfo(), getActiveNotifications(VERSION)));
      // ── Admin notification API ──
      if ((method === "GET" || method === "PUT" || method === "DELETE") && pathname.startsWith("/admin/notifications")) {
        if (!requireAdmin(req, res)) return;
        if (method === "GET") return serveJson(res, getAllNotifications());
        if (method === "DELETE") {
          const id = (req.url ?? "").split("?")[0]?.split("/").pop();
          if (!id) return serveJson(res, { error: "Missing notification id" }, 400);
          return serveJson(res, deleteNotification(id));
        }
        if (method === "PUT") {
          const buf = await readBody(req, getBodyLimit());
          try { const n = JSON.parse(buf.toString("utf-8")); return serveJson(res, upsertNotification(n)); }
          catch { return serveJson(res, { error: "Invalid JSON" }, 400); }
        }
        return serveJson(res, { error: "Method not allowed" }, 405);
      }
      if (method === "POST" && pathname === "/v1/chat/completions") return await handleChatCompletions(req, res, config, rotator);
      if (method === "POST" && pathname === "/v1/messages") return await handleMessages(req, res, config, rotator);
      // pi-mono appends /v1/messages for anthropic models when baseUrl ends with /v1
      if (method === "POST" && pathname === "/v1/v1/messages") return await handleMessages(req, res, config, rotator);
      if (method === "POST" && pathname === "/v1/v1/chat/completions") return await handleChatCompletions(req, res, config, rotator);
      if (method === "POST") {
        // Debug unmatched POST: log path so we can add it
        const peek = await readPeek(req);
        const bodyKeys = tryJsonKeys(peek);
        log.warn(`unmatched POST ${pathname} body_keys=[${bodyKeys}]`);
        return serveJson(res, { error: "Not found", path: pathname, body_keys: bodyKeys }, 404);
      }
      serveJson(res, { error: "Not found" }, 404);
    } catch (error) {
      log.error(`Unhandled request error: ${error instanceof Error ? error.message : String(error)}`);
      if (!res.headersSent) serveJson(res, { error: "Internal server error" }, 500);
      else res.end();
    }
  });
  return server;
}

async function handleMessages(req: IncomingMessage, res: ServerResponse, config: Config, rotator: OpencodeGoRotator): Promise<void> {
  const started = Date.now();
  const bodyBuffer = await readBody(req, getBodyLimit());
  let parsed: Record<string, unknown>;
  try { parsed = JSON.parse(bodyBuffer.toString("utf-8")) as Record<string, unknown>; } catch { return serveJson(res, { error: "Invalid JSON body" }, 400); }
  const model = typeof parsed.model === "string" ? parsed.model : "unknown";
  const account = rotator.selectAccount(model);
  if (!account) return serveJson(res, { error: "No OpenCode Go account available", retryable: true }, 429);
  try {
    const upstream = await forwardToOpenCodeGoMessages(config, account, bodyBuffer, req.headers);
    if (upstream.status === 429 || upstream.status === 403 || upstream.status === 401) {
      const text = await upstream.text().catch(() => "");
      const cooldownMs = upstream.status === 429 ? extractRetryDelayMs(upstream.headers, text, config.rotation?.cooldownMs ?? 300000) : 6 * 60 * 60 * 1000;
      rotator.recordError(account, model, upstream.status, text || upstream.statusText, cooldownMs, Date.now() - started);
      res.writeHead(upstream.status, copyHeaders(upstream.headers, { "Retry-After": String(Math.ceil(cooldownMs / 1000)) }));
      res.end(text || JSON.stringify({ error: upstream.statusText }));
      return;
    }
    const headers = copyHeaders(upstream.headers);
    res.writeHead(upstream.status, headers);
    const tail = await streamAndCapture(upstream, res);
    const usage = extractUsageFromText(tail);
    const usd = estimateUsd(model, usage);
    rotator.recordSuccess(account, model, upstream.status, usage, usd, Date.now() - started);
  } catch (error) {
    rotator.recordError(account, model, 0, error instanceof Error ? error.message : String(error), config.rotation?.cooldownMs ?? 300000, Date.now() - started);
    if (!res.headersSent) serveJson(res, { error: "Upstream request failed" }, 502);
    else res.end();
  } finally {
    rotator.finish(account);
  }
}

async function handleChatCompletions(req: IncomingMessage, res: ServerResponse, config: Config, rotator: OpencodeGoRotator): Promise<void> {
  const started = Date.now();
  const bodyBuffer = await readBody(req, getBodyLimit());
  let parsed: unknown;
  try { parsed = JSON.parse(bodyBuffer.toString("utf-8")); } catch { return serveJson(res, { error: "Invalid JSON body" }, 400); }
  const validation = validateChatCompletionRequest(parsed);
  if (!validation.ok) {
    log.warn(`Chat completion validation failed: ${validation.errors.join("; ")}. Body keys: ${Object.keys(parsed as Record<string, unknown> || {}).join(",")}`);
    return serveJson(res, { error: "Invalid request body", details: validation.errors }, 400);
  }
  const model = validation.value.model;
  const account = rotator.selectAccount(model);
  if (!account) return serveJson(res, { error: "No OpenCode Go account available", retryable: true }, 429);
  try {
    const upstreamBody = normalizeOpenCodeGoBody(validation.value);
    const upstream = await forwardToOpenCodeGo(config, account, Buffer.from(JSON.stringify(upstreamBody)), req.headers);
    if (upstream.status === 429 || upstream.status === 403 || upstream.status === 401) {
      const text = await upstream.text().catch(() => "");
      const cooldownMs = upstream.status === 429 ? extractRetryDelayMs(upstream.headers, text, config.rotation?.cooldownMs ?? 300000) : 6 * 60 * 60 * 1000;
      rotator.recordError(account, model, upstream.status, text || upstream.statusText, cooldownMs, Date.now() - started);
      res.writeHead(upstream.status, copyHeaders(upstream.headers, { "Retry-After": String(Math.ceil(cooldownMs / 1000)) }));
      res.end(text || JSON.stringify({ error: upstream.statusText }));
      return;
    }
    const headers = copyHeaders(upstream.headers);
    res.writeHead(upstream.status, headers);
    const tail = await streamAndCapture(upstream, res);
    const usage = extractUsageFromText(tail);
    const usd = estimateUsd(model, usage);
    rotator.recordSuccess(account, model, upstream.status, usage, usd, Date.now() - started);
  } catch (error) {
    rotator.recordError(account, model, 0, error instanceof Error ? error.message : String(error), config.rotation?.cooldownMs ?? 300000, Date.now() - started);
    if (!res.headersSent) serveJson(res, { error: "Upstream request failed" }, 502);
    else res.end();
  } finally {
    rotator.finish(account);
  }
}

function normalizeOpenCodeGoBody(body: Record<string, unknown>): Record<string, unknown> {
  const messages = Array.isArray(body.messages)
    ? body.messages.map((message) => {
        if (!message || typeof message !== "object" || Array.isArray(message)) return message;
        const record = message as Record<string, unknown>;
        if (record.role === "developer") return { ...record, role: "system" };
        return record;
      })
    : body.messages;
  return { ...body, messages };
}

async function forwardToOpenCodeGoMessages(config: Config, account: RuntimeAccount, body: Buffer, headers: IncomingMessage["headers"]): Promise<Response> {
  const upstreamUrl = `${config.upstreamBaseUrl.replace(/\/+$/, "")}/messages`;
  const forwardHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${account.apiKey}`,
    "x-api-key": account.apiKey,
    "anthropic-version": "2023-06-01",
  };
  const accept = headers.accept;
  if (typeof accept === "string") forwardHeaders.Accept = accept;
  for (const key of ["anthropic-beta"]) {
    const value = headers[key];
    if (typeof value === "string") forwardHeaders[key] = value;
  }
  return await fetch(upstreamUrl, { method: "POST", headers: forwardHeaders, body: body as unknown as BodyInit });
}

async function forwardToOpenCodeGo(config: Config, account: RuntimeAccount, body: Buffer, headers: IncomingMessage["headers"]): Promise<Response> {
  const upstreamUrl = `${config.upstreamBaseUrl.replace(/\/+$/, "")}/chat/completions`;
  const forwardHeaders: Record<string, string> = { "Content-Type": "application/json", Authorization: `Bearer ${account.apiKey}` };
  const accept = headers.accept;
  if (typeof accept === "string") forwardHeaders.Accept = accept;
  const response = await fetch(upstreamUrl, { method: "POST", headers: forwardHeaders, body: body as unknown as BodyInit });
  if (response.status >= 400) {
    log.warn(`upstream ${upstreamUrl} → ${response.status} ${response.statusText}`);
  }
  return response;
}

async function readPeek(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as ArrayBuffer);
    size += buf.length;
    chunks.push(buf);
    if (size > 4096) break;
  }
  const combined = Buffer.concat(chunks);
  // Re-push consumed data? Not needed for debug; just read and discard
  return combined.toString("utf-8").slice(0, 500);
}

function tryJsonKeys(text: string): string {
  try { return Object.keys(JSON.parse(text) as Record<string, unknown>).join(","); } catch { return text.slice(0, 80); }
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as ArrayBuffer);
    size += buf.length;
    if (size > limit) throw new Error(`Payload too large; limit ${limit}`);
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function getBodyLimit(): number {
  const raw = process.env.PI_OPENCODE_GO_ROTATOR_MAX_BODY_BYTES;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_BODY_LIMIT;
}

function copyHeaders(headers: Headers, extra: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = { ...extra };
  headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower !== "connection" && lower !== "transfer-encoding" && lower !== "content-length") out[key] = value;
  });
  return out;
}

async function streamAndCapture(response: Response, res: ServerResponse): Promise<string> {
  if (!response.body) return "";
  const nodeStream = Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream);
  let tail = "";
  for await (const chunk of nodeStream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as ArrayBuffer);
    tail += buf.toString("utf-8");
    if (tail.length > 64 * 1024) tail = tail.slice(-64 * 1024);
    if (!res.destroyed) res.write(buf);
  }
  res.end();
  return tail;
}

function extractRetryDelayMs(headers: Headers, text: string, fallbackMs: number): number {
  const retryAfter = headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds * 1000);
  }
  const match = text.match(/retry\s*(?:after|in)\s*([0-9.]+)\s*(ms|s|m)?/i);
  if (match?.[1]) {
    const value = Number(match[1]);
    const unit = (match[2] ?? "s").toLowerCase();
    if (Number.isFinite(value) && value > 0) return Math.ceil(unit === "ms" ? value : unit === "m" ? value * 60000 : value * 1000);
  }
  return fallbackMs;
}
