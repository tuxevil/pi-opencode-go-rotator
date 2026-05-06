#!/usr/bin/env python3
"""Import OpenCode Go reference data into pi-opencode-go-rotator ledger and state."""
import json, os

REF = os.path.expanduser("~/.pi-opencode-go-rotator/opencodego-reference.jsonl")
HIST = os.path.expanduser("~/.pi-opencode-go-rotator/request-history.jsonl")
STATE = os.path.expanduser("~/.pi-opencode-go-rotator/state.json")

with open(REF) as f:
    refs = [json.loads(line) for line in f if line.strip()]

now_base = 1777693500000
entries = []
for i, r in enumerate(refs):
    entries.append(dict(
        timestamp=now_base + i * 60000,
        accountId="opencode-go-1",
        model=r["model"],
        statusCode=200,
        estimatedUsd=r["cost"],
        totalMs=0,
        inputTokens=r["inputTokens"],
        outputTokens=r["outputTokens"],
        cacheReadTokens=0,
        cacheWriteTokens=0,
    ))

with open(HIST, "w") as f:
    for e in entries:
        f.write(json.dumps(e) + "\n")

total_usd = sum(e["estimatedUsd"] for e in entries)
total_reqs = len(entries)
total_in = sum(e["inputTokens"] for e in entries)
total_out = sum(e["outputTokens"] for e in entries)

state = {
    "accounts": {
        "opencode-go-1": {
            "id": "opencode-go-1",
            "totalRequests": total_reqs,
            "totalEstimatedUsd": round(total_usd, 6),
            "cooldownUntil": 0,
            "lastUsed": 0,
            "lastError": None,
            "consecutiveErrors": 0,
            "inFlight": 0,
            "windows": {
                "fiveHour": {"periodStart": now_base, "requests": total_reqs, "estimatedUsd": round(total_usd, 6), "inputTokens": total_in, "outputTokens": total_out, "cacheReadTokens": 0, "cacheWriteTokens": 0},
                "week": {"periodStart": now_base, "requests": total_reqs, "estimatedUsd": round(total_usd, 6), "inputTokens": total_in, "outputTokens": total_out, "cacheReadTokens": 0, "cacheWriteTokens": 0},
                "month": {"periodStart": now_base, "requests": total_reqs, "estimatedUsd": round(total_usd, 6), "inputTokens": total_in, "outputTokens": total_out, "cacheReadTokens": 0, "cacheWriteTokens": 0},
            },
        }
    },
    "requestLog": list(reversed(entries)),
    "startedAt": now_base,
}
with open(STATE, "w") as f:
    json.dump(state, f, indent=2)

print(f"import-history: {total_reqs} requests, ${total_usd:.4f} total written to state + ledger")
