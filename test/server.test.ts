import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { startServer } from "../src/proxy.ts";
import { OpencodeGoRotator } from "../src/rotator.ts";
import { loadState } from "../src/store.ts";
import type { Config } from "../src/types.ts";

async function listen(server: Server): Promise<number> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("no port");
  return addr.port;
}

async function close(server: Server): Promise<void> {
  if (!server.listening) return;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

test("smoke: status endpoint responds", async () => {
  process.env.TEST_OPENCODE_KEY = "test-key";
  const config: Config = { proxyPort: 0, upstreamBaseUrl: "http://127.0.0.1:1/v1", accounts: [{ id: "a", keyEnv: "TEST_OPENCODE_KEY" }] };
  const rotator = new OpencodeGoRotator(config, loadState(config));
  const server = startServer(config, rotator);
  const port = await listen(server);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/status`);
    assert.equal(response.status, 200);
    const body = await response.json() as { accounts: unknown[] };
    assert.equal(body.accounts.length, 1);
  } finally {
    await close(server);
  }
});

test("contract: proxies OpenAI chat completion and tracks usage", async () => {
  const upstream = createServer((req, res) => {
    assert.equal(req.headers.authorization, "Bearer real-key");
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ id: "ok", choices: [], usage: { prompt_tokens: 870, completion_tokens: 200, input_tokens_details: { cached_tokens: 55000 } } }));
  });
  const upstreamPort = await listen(upstream);
  process.env.TEST_OPENCODE_KEY = "real-key";
  const config: Config = { proxyPort: 0, upstreamBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`, accounts: [{ id: "a", keyEnv: "TEST_OPENCODE_KEY" }] };
  const rotator = new OpencodeGoRotator(config, loadState(config));
  const server = startServer(config, rotator);
  const port = await listen(server);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer dummy" },
      body: JSON.stringify({ model: "kimi-k2.6", messages: [] }),
    });
    assert.equal(response.status, 200);
    await response.text();
    const status = await fetch(`http://127.0.0.1:${port}/status`).then((r) => r.json()) as { accounts: Array<{ totalRequests: number; totalEstimatedUsd: number }> };
    assert.equal(status.accounts[0]?.totalRequests, 1);
    assert.ok((status.accounts[0]?.totalEstimatedUsd ?? 0) > 0.0001, `got ${status.accounts[0]?.totalEstimatedUsd}`);
    assert.ok(status.accounts[0]?.totalRequests === 1, `got ${status.accounts[0]?.totalRequests}`);
  } finally {
    await close(server);
    await close(upstream);
  }
});

test("normalizes developer role to system for OpenCode Go compatibility", async () => {
  let upstreamBody = "";
  const upstream = createServer((req, res) => {
    req.on("data", (chunk) => { upstreamBody += chunk.toString(); });
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: "ok", choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
    });
  });
  const upstreamPort = await listen(upstream);
  process.env.TEST_OPENCODE_KEY = "real-key";
  const config: Config = { proxyPort: 0, upstreamBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`, accounts: [{ id: "a", keyEnv: "TEST_OPENCODE_KEY" }] };
  const rotator = new OpencodeGoRotator(config, loadState(config));
  const server = startServer(config, rotator);
  const port = await listen(server);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "deepseek-v4-flash", messages: [{ role: "developer", content: "rules" }, { role: "user", content: "hi" }] }),
    });
    assert.equal(response.status, 200);
    await response.text();
    const parsed = JSON.parse(upstreamBody) as { messages: Array<{ role: string }> };
    assert.equal(parsed.messages[0]?.role, "system");
    assert.equal(parsed.messages[1]?.role, "user");
  } finally {
    await close(server);
    await close(upstream);
  }
});
