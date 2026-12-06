#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STAGES } from '../state.mjs';
import { readEvents, summarize } from '../events.mjs';

// Stages that stop for Faizan's yes; the approval key has the same name as the stage.
const HUMAN = new Set(['brainstorm', 'spec', 'pr', 'merge']);
const ASSETS = { '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/app.css': ['app.css', 'text/css; charset=utf-8'] };

// Read-only live view of specs/<T>/state.json. Nothing here writes state: orch.mjs stays the only writer,
// so the page can never disagree with the gates. Loopback only, because state names tickets and Jira moves.

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function snapshot(root) {
  const specs = path.join(root, 'specs');
  let active = null;
  try { active = fs.readFileSync(path.join(specs, 'ACTIVE'), 'utf8').trim() || null; } catch { /* none */ }
  let names = [];
  try { names = fs.readdirSync(specs, { withFileTypes: true }).filter((e) => e.isDirectory() && /^[A-Z]+-\d+$/.test(e.name)).map((e) => e.name); } catch { /* no specs */ }
  const tickets = [];
  for (const ticket of names) {
    let st = null;
    try { st = JSON.parse(fs.readFileSync(path.join(specs, ticket, 'state.json'), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') continue; } // folder without state.json is not a ticket under the loop
    const corrupt = !st || !STAGES.includes(st.stage);
    const events = readEvents(root, ticket);
    tickets.push({
      ticket,
      stage: corrupt ? null : st.stage,
      stageIndex: corrupt ? -1 : STAGES.indexOf(st.stage),
      approvals: corrupt ? {} : st.approvals ?? {},
      pendingJira: corrupt ? null : st.pendingJira ?? null,
      hasEvidence: fs.existsSync(path.join(specs, ticket, 'evidence.html')),
      updated: corrupt ? null : st.updated ?? null,
      corrupt,
      waitingOnYou: !corrupt && HUMAN.has(st.stage) && !st.approvals?.[st.stage] ? st.stage : null,
      events: events.slice(-200),
      summary: summarize(events, corrupt ? null : st.stage),
    });
  }
  return { active, tickets };
}

export function startServer({ root, port = 4177, pollMs = 1000 }) {
  const clients = new Set();
  let last = JSON.stringify(snapshot(root));
  // Poll instead of fs.watch: recursive watch is unreliable on Windows, and one small read per second is free.
  const timer = setInterval(() => {
    if (!clients.size) return;
    const now = JSON.stringify(snapshot(root));
    if (now === last) return;
    last = now;
    for (const c of clients) c.write(`data: ${now}\n\n`);
  }, pollMs);

  const server = http.createServer((req, res) => {
    if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }).end('read-only'); return; }
    const url = req.url.split('?')[0];
    if (url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(path.join(HERE, 'index.html')));
    } else if (ASSETS[url]) {
      res.writeHead(200, { 'Content-Type': ASSETS[url][1], 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(path.join(HERE, ASSETS[url][0])));
    } else if (url === '/api/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(snapshot(root)));
    } else if (url === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      last = JSON.stringify(snapshot(root));
      res.write(`data: ${last}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
    } else {
      res.writeHead(404).end('not found');
    }
  });
  server.on('close', () => clearInterval(timer));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  const root = process.env.ORCH_ROOT ?? path.resolve(HERE, '..', '..');
  const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 4177);
  startServer({ root, port }).then((s) => console.log(`Pipeline view: http://127.0.0.1:${s.address().port}  (Ctrl+C to stop)`))
    .catch((e) => { console.error(e.code === 'EADDRINUSE' ? `port ${port} is busy; try --port=4178` : e.message); process.exit(1); });
}
