import type { ServerResponse } from "node:http";
import type { StatusResponse } from "./types.ts";
import { MODEL_PRICING } from "./pricing.ts";

export function serveJson(res: ServerResponse, data: unknown, status = 200): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data, null, 2));
}

export function serveDashboard(res: ServerResponse): void {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html>
<html><head><meta charset="utf-8"><title>pi-opencode-go-rotator</title>
<style>
body{font-family:ui-sans-serif,system-ui;background:#0b1020;color:#e6edf3;margin:0;padding:24px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}.card{background:#111827;border:1px solid #263247;border-radius:14px;padding:16px}.bar{height:10px;background:#263247;border-radius:99px;overflow:hidden}.fill{height:100%;background:#22c55e}.warn{background:#f59e0b}.bad{background:#ef4444}.muted{color:#9ca3af}.row{display:flex;justify-content:space-between;gap:12px;margin:6px 0}.pill{display:inline-block;padding:2px 8px;border-radius:99px;background:#263247}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #263247;padding:6px;text-align:left}code{color:#93c5fd}</style>
</head><body>
<h1>pi-opencode-go-rotator</h1>
<div id="updateBanner" class="card" style="display:none;background:#1a3a1a;border-color:#22c55e"></div>
<div id="notifications"></div>
<div id="summary" class="card">Loading...</div>
<h2>Consumption by Model</h2><div id="byModel" class="card"></div>
<h2>Accounts</h2><div id="accounts" class="grid"></div>
<h2>Pricing</h2><div id="pricing" class="card"></div>
<h2>Recent Requests</h2><div id="log" class="card"></div>
<script>
const usd = n => '$' + Number(n || 0).toFixed(4);
function pct(used, total){ return Math.min(100, Math.round((used/total)*100)); }
function bar(label, used, total){ const p=pct(used,total); const cls=p>90?'bad':p>75?'warn':''; return '<div class=row><span>'+label+'</span><span>'+usd(used)+' / '+usd(total)+' ('+p+'%)</span></div><div class=bar><div class="fill '+cls+'" style="width:'+p+'%"></div></div>'; }
function dismissNotif(id){ var d=JSON.parse(localStorage.getItem('dismissedNotifs')||'[]'); d.push(id); localStorage.setItem('dismissedNotifs',JSON.stringify(d)); refresh(); }
function dismissAllNotifs(){ localStorage.setItem('dismissedNotifs','[]'); refresh(); }
async function refresh(){
 const s = await fetch('/status').then(r=>r.json());
 // Update banner
 if(s.updateInfo && s.updateInfo.updateAvailable){
  document.getElementById('updateBanner').style.display='block';
  document.getElementById('updateBanner').innerHTML='<b>Update available:</b> v'+s.updateInfo.latestVersion+' (current: v'+s.updateInfo.currentVersion+') <a class=pill href="https://github.com/tuxevil/pi-opencode-go-rotator/releases" target=_blank>Changelog</a>';
 }
 // Notifications
 var dismissed = JSON.parse(localStorage.getItem('dismissedNotifs')||'[]');
 if(s.notifications && s.notifications.length){
  var active = s.notifications.filter(function(n){ return dismissed.indexOf(n.id)===-1; });
  if(active.length){
   document.getElementById('notifications').innerHTML = active.map(function(n){
    return '<div class="card" id="notif-'+n.id+'" style="border-left:3px solid '+(n.type==='critical'?'#ef4444':n.type==='warning'?'#f59e0b':'#22c55e')+'"><div class=row><b>'+n.title+'</b> <span class=pill>'+n.type+'</span></div><p>'+n.message+'</p><div class=row>'+(n.actionUrl?'<a href="'+n.actionUrl+'" target=_blank class=pill>'+n.actionLabel+'</a>':'')+'<button class=pill data-dismiss="'+n.id+'" style="cursor:pointer;margin-left:auto">Dismiss</button></div></div>';
   }).join('');
  }
 }
 document.getElementById('summary').innerHTML = '<div class=row><b>Upstream</b><code>'+s.upstreamBaseUrl+'</code></div><div class=row><b>Uptime</b><span>'+Math.round(s.uptimeSeconds)+'s</span></div><div class=row><b>Total estimated use</b><span>'+usd(s.totals.estimatedUsd)+'</span></div><div class=row><b>Total requests</b><span>'+s.totals.requests+'</span></div>';
 document.getElementById('accounts').innerHTML = s.accounts.map(a => '<div class=card><h3>'+a.label+' <span class=pill>'+a.status+'</span></h3><div class=muted>'+a.id+' · env '+a.keyEnv+'</div>'+bar('5h',a.windows.fiveHour.estimatedUsd,s.budgets.fiveHourUsd)+bar('week',a.windows.week.estimatedUsd,s.budgets.weekUsd)+bar('month',a.windows.month.estimatedUsd,s.budgets.monthUsd)+'<div class=row><span>Requests</span><span>'+a.totalRequests+'</span></div>'+(a.lastError?'<p class=bad>'+a.lastError+'</p>':'')+'</div>').join('');
 // Pricing table
 if (s.pricing) {
  const pr = Object.entries(s.pricing).sort(([,a],[,b]) => a.inputPer1M - b.inputPer1M);
  document.getElementById('pricing').innerHTML = '<table><thead><tr><th>Model</th><th>$/1M</th><th>Source</th></tr></thead><tbody>'+pr.map(([m,p])=>'<tr><td><code>'+m+'</code></td><td>$'+p.inputPer1M.toFixed(4)+'</td><td>'+p.source+'</td></tr>').join('')+'</tbody></table>';
 }
 // Consumption by model
 if (s.modelConsumption) {
  document.getElementById('byModel').innerHTML = '<table><thead><tr><th>Model</th><th>Requests</th><th>USD</th><th>Input tokens</th><th>Output tokens</th></tr></thead><tbody>'+s.modelConsumption.map(m=>'<tr><td><code>'+m.model+'</code></td><td>'+m.requests+'</td><td>'+usd(m.usd)+'</td><td>'+m.inputTokens.toLocaleString()+'</td><td>'+m.outputTokens.toLocaleString()+'</td></tr>').join('')+'</tbody></table>';
 }
 document.getElementById('log').innerHTML = '<table><thead><tr><th>Time</th><th>Account</th><th>Model</th><th>Status</th><th>USD</th><th>ms</th></tr></thead><tbody>'+s.requestLog.slice(0,200).map(e=>'<tr><td>'+new Date(e.timestamp).toLocaleTimeString()+'</td><td>'+e.accountId+'</td><td>'+e.model+'</td><td>'+e.statusCode+'</td><td>'+usd(e.estimatedUsd)+'</td><td>'+e.totalMs+'</td></tr>').join('')+'</tbody></table>';
}
refresh(); setInterval(refresh, 3000);
document.addEventListener('click', function(e){ if(e.target.dataset.dismiss) dismissNotif(e.target.dataset.dismiss); });
</script></body></html>`);
}

export function buildStatusResponse(version: string, startedAt: number, proxyPort: number, upstreamBaseUrl: string, budgets: StatusResponse["budgets"], accounts: StatusResponse["accounts"], requestLog: StatusResponse["requestLog"], updateInfo?: { currentVersion: string; latestVersion: string | null; updateAvailable: boolean; checkedAt: number }, notifications?: Array<{ id: string; type: string; title: string; message: string; createdAt: number; actionUrl?: string | null; actionLabel?: string | null }>): StatusResponse {
  const totals = requestLog.reduce((acc, e) => {
    acc.requests += 1;
    acc.estimatedUsd += e.estimatedUsd;
    acc.inputTokens += e.inputTokens;
    acc.outputTokens += e.outputTokens;
    acc.cacheReadTokens += e.cacheReadTokens;
    acc.cacheWriteTokens += e.cacheWriteTokens;
    return acc;
  }, { requests: 0, estimatedUsd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
  totals.estimatedUsd = Math.round(totals.estimatedUsd * 1_000_000) / 1_000_000;
  const modelConsumption = buildModelConsumption(requestLog);
  return { version, proxyPort, upstreamBaseUrl, uptimeSeconds: (Date.now() - startedAt) / 1000, budgets, accounts, totals, requestLog, pricing: MODEL_PRICING, modelConsumption, updateInfo, notifications } as StatusResponse & { pricing: unknown; modelConsumption: ReturnType<typeof buildModelConsumption>; updateInfo?: unknown; notifications?: unknown };
}

function buildModelConsumption(log: StatusResponse["requestLog"]): Array<{ model: string; requests: number; usd: number; inputTokens: number; outputTokens: number }> {
  const map = new Map<string, { requests: number; usd: number; inputTokens: number; outputTokens: number }>();
  for (const entry of log) {
    const existing = map.get(entry.model) ?? { requests: 0, usd: 0, inputTokens: 0, outputTokens: 0 };
    existing.requests += 1;
    existing.usd += entry.estimatedUsd;
    existing.inputTokens += entry.inputTokens;
    existing.outputTokens += entry.outputTokens;
    map.set(entry.model, existing);
  }
  return Array.from(map.entries())
    .map(([model, data]) => ({ model, ...data, usd: Math.round(data.usd * 1_000_000) / 1_000_000 }))
    .sort((a, b) => b.usd - a.usd);
}
