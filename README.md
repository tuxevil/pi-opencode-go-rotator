# pi-opencode-go-rotator

Budget-aware multi-account rotation proxy for **OpenCode Go** flat-rate subscriptions.

Purpose: reuse the dashboard/statistics value of `pi-antigravity-rotator` without touching it, focused only on OpenCode Go accounts whose subscriptions expose rolling dollar-value limits.

## Consumers

- pi.dev agents using provider `opencode-go` through local proxy.
- Human operator watching dashboard at `/dashboard`.

## Limits model

OpenCode Go publishes rolling limits per account:

| Window | Budget |
|---|---:|
| 5 hours | `$12` |
| Week | `$30` |
| Month | `$60` |

This proxy estimates used budget from response token usage and OpenCode Go pricing. If upstream returns `429`, account enters cooldown and routing avoids cascade pressure.

## Install

```bash
npm install -g pi-opencode-go-rotator
pi-opencode-go-rotator init
# Optional, after you are ready to point pi at the proxy:
pi-opencode-go-rotator configure-pi
```

## Required environment variables / env file

Never put API keys in `accounts.json`. Store env var names only.

For global install or service use, put secrets in:

```text
~/.pi-opencode-go-rotator/.env
```

Recommended permissions:

```bash
mkdir -p ~/.pi-opencode-go-rotator
chmod 700 ~/.pi-opencode-go-rotator
cat > ~/.pi-opencode-go-rotator/.env <<'EOF'
OPENCODE_GO_KEY_1="replace-with-key-1"
OPENCODE_GO_KEY_2="replace-with-key-2"
PI_OPENCODE_GO_ROTATOR_DUMMY_KEY="proxy-managed"
PI_OPENCODE_GO_ROTATOR_LOG_LEVEL="info"
PI_OPENCODE_GO_ROTATOR_MAX_BODY_BYTES="26214400"
EOF
chmod 600 ~/.pi-opencode-go-rotator/.env
```

Shell exports also work and override `.env`:

```bash
export OPENCODE_GO_KEY_1="..."
export OPENCODE_GO_KEY_2="..."
```

## Config

Default path:

```text
~/.pi-opencode-go-rotator/accounts.json
```

Example:

```json
{
  "proxyPort": 51210,
  "upstreamBaseUrl": "https://opencode.ai/zen/go/v1",
  "accounts": [
    { "id": "opencode-go-1", "label": "OpenCode Go Account 1", "keyEnv": "OPENCODE_GO_KEY_1" },
    { "id": "opencode-go-2", "label": "OpenCode Go Account 2", "keyEnv": "OPENCODE_GO_KEY_2" }
  ],
  "rotation": {
    "maxConcurrentRequestsPerAccount": 1,
    "cooldownMs": 300000,
    "budgetGuardPercent": 95
  }
}
```

## Run

From source:

```bash
node src/cli.ts start
# dashboard: http://localhost:51210/dashboard
```

Global install from local checkout:

```bash
npm install -g /root/pi-opencode-go-rotator
pi-opencode-go-rotator start
```

`init` only creates local rotator config. `configure-pi` is the command that modifies `~/.pi/agent/models.json`.

## Service template

System service management belongs to infra, but this is a working systemd unit template:

```ini
[Unit]
Description=pi-opencode-go-rotator
After=network-online.target

[Service]
Type=simple
User=root
Environment=PI_OPENCODE_GO_ROTATOR_DIR=/root/.pi-opencode-go-rotator
EnvironmentFile=/root/.pi-opencode-go-rotator/.env
ExecStart=/usr/bin/pi-opencode-go-rotator start
Restart=always
RestartSec=5
WorkingDirectory=/root/pi-opencode-go-rotator

[Install]
WantedBy=multi-user.target
```

## Contract

### `POST /v1/chat/completions`

OpenAI-compatible chat completions request. Proxy validates minimum fields:

```json
{
  "model": "kimi-k2.6",
  "messages": [{ "role": "user", "content": "hello" }],
  "stream": true
}
```

Response is streamed from OpenCode Go unchanged. Proxy swaps `Authorization` to selected account key.

### `GET /status`

Returns dashboard data:

```json
{
  "budgets": { "fiveHourUsd": 12, "weekUsd": 30, "monthUsd": 60 },
  "accounts": [],
  "requestLog": []
}
```

### `GET /dashboard`

HTML dashboard with per-account budget bars, request log, and estimated USD usage.

## Safety behavior

- no hardcoded API keys
- one in-flight request per account by default
- `429` triggers cooldown and no immediate pool cascade
- `401`/`403` triggers long cooldown
- budget guard stops routing account after configured percentage

## Tests

```bash
npm install
npm test
npm run typecheck
npm run check
```

Tests include:

- smoke test: server starts and `/status` responds
- contract test: request validation and proxy response usage tracking
- pricing test: official OpenCode Go pricing matches public request estimates
# pi-opencode-go-rotator
