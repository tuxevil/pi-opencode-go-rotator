#!/usr/bin/env python3
"""Sync OpenCode Go usage history into rotator ledger and state.
Reads the full usage dump from OPENCODE_DUMP env var or stdin.
Usage:
  cat usage.txt | python3 tools/sync-history.py
  OPENCODE_DUMP="$(cat usage.txt)" python3 tools/sync-history.py
"""
import json, os, re, sys

text = os.environ.get("OPENCODE_DUMP") or sys.stdin.read()
if not text.strip():
    print("ERROR: no input. Pipe usage dump or set OPENCODE_DUMP env var.")
    sys.exit(1)

points = []
for line in text.strip().split('\n'):
    # Flexible parse: date (skip) model (word) input(number) output(number) Go($cost)
    m = re.search(r'^\S.*?\s{2,}([a-z][-a-z0-9.]*)\s+(\d{2,})\s+(\d+)\s+Go\s*\(\s*\$([0-9.]+)', line)
    if not m:
        continue
    model = m.group(1)
    ins = int(m.group(2))
    out = int(m.group(3))
    cost = float(m.group(4))
    points.append((model, ins, out, cost))

CONFIG_DIR = os.path.expanduser("~/.pi-opencode-go-rotator")
REF = os.path.join(CONFIG_DIR, "opencodego-reference.jsonl")
HIST = os.path.join(CONFIG_DIR, "request-history.jsonl")
STATE = os.path.join(CONFIG_DIR, "state.json")

# Save clean reference
with open(REF, "w") as f:
    for model, ins, out, cost in points:
        f.write(json.dumps({"model": model, "inputTokens": ins, "outputTokens": out, "cost": cost, "source": "opencodego"}) + "\n")

# Build entries
now_base = 1777693500000
entries = []
for i, (model, ins, out, cost) in enumerate(points):
    entries.append(dict(
        timestamp=now_base + i * 60000,
        accountId="opencode-go-1",
        model=model,
        statusCode=200,
        estimatedUsd=cost,
        totalMs=0,
        inputTokens=ins,
        outputTokens=out,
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

# Summary
model_data = {}
for model, ins, out, cost in points:
    model_data.setdefault(model, []).append((ins, out, cost))
print(f"Synced {total_reqs} requests · ${total_usd:.4f} total")
print(f"Weekly: ${total_usd:.2f}/$30 = {total_usd/30*100:.0f}%")
print(f"Monthly: ${total_usd:.2f}/$60 = {total_usd/60*100:.0f}%")
print()
for model in sorted(model_data.keys()):
    pts = model_data[model]
    mc = sum(c for _,_,c in pts)
    print(f"  {model:25s} {len(pts):4d}  ${mc:8.4f}")
