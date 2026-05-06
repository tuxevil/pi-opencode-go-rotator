import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { getEnvPath } from "./env.ts";
import { getAccountsPath, getConfigDir, getStatePath } from "./paths.ts";
import { loadConfigEnv } from "./env.ts";
import { loadConfig, loadState, writeExampleConfig } from "./store.ts";
import { OpencodeGoRotator } from "./rotator.ts";
import { startServer } from "./proxy.ts";
import { logger } from "./logger.ts";

const log = logger.child("cli");

const command = process.argv[2] ?? "help";

try {
  loadConfigEnv();

  if (command === "init") {
    writeExampleConfig();
    console.log(`Created/verified ${getAccountsPath()}`);
    console.log(`Store keys in ${getEnvPath()} or export OPENCODE_GO_KEY_1/2, then run: pi-opencode-go-rotator start`);
    console.log("To point pi at this proxy later, run: pi-opencode-go-rotator configure-pi");
  } else if (command === "configure-pi") {
    ensurePiModelsConfig();
    console.log("Updated ~/.pi/agent/models.json provider opencode-go to use local proxy.");
  } else if (command === "start") {
    mkdirSync(getConfigDir(), { recursive: true });
    if (!existsSync(getAccountsPath())) writeExampleConfig();
    const config = loadConfig();
    const state = loadState(config);
    const rotator = new OpencodeGoRotator(config, state, getStatePath());
    const server = startServer(config, rotator);
    server.listen(config.proxyPort, "0.0.0.0", () => {
      log.info(`listening on http://0.0.0.0:${config.proxyPort}`);
      log.info(`dashboard http://localhost:${config.proxyPort}/dashboard`);
    });
    const shutdown = (): void => {
      log.info("shutdown requested");
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(1), 10_000).unref();
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } else {
    console.log(`Usage:
  pi-opencode-go-rotator init
  pi-opencode-go-rotator configure-pi
  pi-opencode-go-rotator start

Config: ${getAccountsPath()}
Env file: ${getEnvPath()}`);
  }
} catch (error) {
  log.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

function ensurePiModelsConfig(): void {
  const piDir = join(homedir(), ".pi", "agent");
  const modelsPath = join(piDir, "models.json");
  mkdirSync(piDir, { recursive: true });
  let models: Record<string, unknown> = {};
  if (existsSync(modelsPath)) {
    try { models = JSON.parse(readFileSync(modelsPath, "utf-8")) as Record<string, unknown>; } catch { models = {}; }
  }
  const providers = (models.providers && typeof models.providers === "object" ? models.providers : {}) as Record<string, Record<string, unknown>>;
  const current = providers["opencode-go"] ?? {};
  providers["opencode-go"] = { ...current, baseUrl: "http://localhost:51210/v1", apiKey: "PI_OPENCODE_GO_ROTATOR_DUMMY_KEY", authHeader: true };
  models.providers = providers;
  writeFileSync(modelsPath, JSON.stringify(models, null, 2) + "\n");
}
