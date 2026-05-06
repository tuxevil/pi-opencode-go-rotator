import type { IncomingMessage, ServerResponse } from "node:http";

export function getConfiguredAdminToken(): string | null {
  const token = process.env.PI_OPENCODE_GO_ROTATOR_ADMIN_TOKEN?.trim();
  return token || null;
}

function getRequestAdminToken(req: IncomingMessage): string | null {
  const header = req.headers["x-rotator-admin-token"];
  if (typeof header === "string" && header) return header;
  if (Array.isArray(header) && header[0]) return header[0];

  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice("bearer ".length).trim();
  }
  try {
    const url = new URL(req.url || "/", "http://localhost");
    return url.searchParams.get("token");
  } catch {
    return null;
  }
}

export function isAdminAuthorized(req: IncomingMessage): boolean {
  const expected = getConfiguredAdminToken();
  if (!expected) return true; // no token set = open access
  return getRequestAdminToken(req) === expected;
}

export function requireAdmin(req: IncomingMessage, res: ServerResponse): boolean {
  if (isAdminAuthorized(req)) return true;
  res.writeHead(401, { "Content-Type": "application/json", "Cache-Control": "no-store", "WWW-Authenticate": "Bearer" });
  res.end(JSON.stringify({ error: "Unauthorized" }));
  return false;
}
