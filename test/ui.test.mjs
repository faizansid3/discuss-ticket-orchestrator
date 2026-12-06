import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpRoot, put } from './_helpers.mjs';
import { snapshot, startServer } from '../ui/server.mjs';

const state = (stage, extra = {}) => JSON.stringify({ ticket: 'QUAL-1', stage, approvals: { brainstorm: true }, pendingJira: null, ...extra });

test('no specs folder gives an empty snapshot', () => {
  assert.deepEqual(snapshot(tmpRoot()), { active: null, tickets: [] });
});

test('one ticket reports stage, approvals, pending move and evidence', () => {
  const r = tmpRoot();
  put(r, 'specs/QUAL-1/state.json', state('prove', { pendingJira: 'In Review' }));
  put(r, 'specs/QUAL-1/evidence.html', '<p>x</p>');
  put(r, 'specs/ACTIVE', 'QUAL-1');
  const s = snapshot(r);
  assert.equal(s.active, 'QUAL-1');
  assert.equal(s.tickets.length, 1);
  const { events, summary, waitingOnYou, updated, ...core } = s.tickets[0];
  assert.deepEqual(core, { ticket: 'QUAL-1', stage: 'prove', stageIndex: 4, approvals: { brainstorm: true }, pendingJira: 'In Review', hasEvidence: true, corrupt: false });
  assert.deepEqual(events, []);
  assert.equal(waitingOnYou, null);
});

test('corrupt state is listed, not fatal', () => {
  const r = tmpRoot();
  put(r, 'specs/QUAL-2/state.json', '{nope');
  const t = snapshot(r).tickets[0];
  assert.equal(t.ticket, 'QUAL-2');
  assert.equal(t.corrupt, true);
});

test('folders that are not tickets are ignored', () => {
  const r = tmpRoot();
  put(r, 'specs/notes/state.json', state('spec'));
  put(r, 'specs/qual-9/state.json', state('spec'));
  assert.equal(snapshot(r).tickets.length, 0);
});

const get = (port, p, method = 'GET') => new Promise((res, rej) => {
  const q = http.request({ host: '127.0.0.1', port, path: p, method }, (resp) => {
    let b = ''; resp.on('data', (c) => (b += c)); resp.on('end', () => res({ status: resp.statusCode, body: b, type: resp.headers['content-type'] }));
  });
  q.on('error', rej); q.end();
});

test('api, methods, 404 and loopback binding', async () => {
  const r = tmpRoot();
  put(r, 'specs/QUAL-1/state.json', state('spec'));
  const srv = await startServer({ root: r, port: 0 });
  try {
    assert.equal(srv.address().address, '127.0.0.1');
    const port = srv.address().port;
    const api = await get(port, '/api/state');
    assert.equal(api.status, 200);
    assert.equal(JSON.parse(api.body).tickets[0].stage, 'spec');
    assert.equal((await get(port, '/api/state', 'POST')).status, 405);
    assert.equal((await get(port, '/nope')).status, 404);
    const page = await get(port, '/');
    assert.equal(page.status, 200);
    assert.match(page.type, /text\/html/);
  } finally { srv.close(); srv.closeAllConnections(); }
});

test('events push on change only', async () => {
  const r = tmpRoot();
  put(r, 'specs/QUAL-1/state.json', state('spec'));
  const srv = await startServer({ root: r, port: 0, pollMs: 50 });
  const port = srv.address().port;
  const msgs = [];
  const req = http.get({ host: '127.0.0.1', port, path: '/events' }, (resp) => {
    assert.match(resp.headers['content-type'], /text\/event-stream/);
    resp.on('data', (c) => { for (const m of String(c).split('\n\n')) if (m.startsWith('data: ')) msgs.push(JSON.parse(m.slice(6))); });
  });
  try {
    await new Promise((x) => setTimeout(x, 300));
    assert.equal(msgs.length, 1, 'one snapshot on connect, nothing while unchanged');
    assert.equal(msgs[0].tickets[0].stage, 'spec');
    fs.writeFileSync(path.join(r, 'specs/QUAL-1/state.json'), state('build'));
    await new Promise((x) => setTimeout(x, 300));
    assert.equal(msgs.length, 2);
    assert.equal(msgs[1].tickets[0].stage, 'build');
  } finally { req.destroy(); srv.close(); srv.closeAllConnections(); }
});

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');

test('page code never uses innerHTML and honours reduced motion', () => {
  for (const f of ['index.html', 'app.js', 'app.css']) {
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(fs.readFileSync(path.join(UI, f), 'utf8')), f);
  }
  assert.match(fs.readFileSync(path.join(UI, 'app.css'), 'utf8'), /prefers-reduced-motion/);
});

test('static assets are served, and only the whitelisted ones', async () => {
  const srv = await startServer({ root: tmpRoot(), port: 0 });
  try {
    const port = srv.address().port;
    const js = await get(port, '/app.js');
    assert.equal(js.status, 200);
    assert.match(js.type, /javascript/);
    const css = await get(port, '/app.css');
    assert.match(css.type, /text\/css/);
    assert.equal((await get(port, '/server.mjs')).status, 404);
    assert.equal((await get(port, '/..%2Fstate.mjs')).status, 404);
  } finally { srv.close(); srv.closeAllConnections(); }
});

test('snapshot carries events and the derived summary', () => {
  const r = tmpRoot();
  put(r, 'specs/QUAL-1/state.json', state('spec'));
  put(r, 'specs/QUAL-1/events.jsonl', JSON.stringify({ seq: 1, ts: '2026-12-07T10:00:00Z', type: 'start', stage: 'brainstorm', text: 'Ticket started' }) + '\n');
  const t = snapshot(r).tickets[0];
  assert.equal(t.events.length, 1);
  assert.equal(t.summary.startedAt, '2026-12-07T10:00:00Z');
  assert.equal(t.waitingOnYou, 'spec'); // spec stage, spec approval missing
});

test('waitingOnYou is null when not at a human stop or already approved', () => {
  const r = tmpRoot();
  put(r, 'specs/QUAL-1/state.json', state('build'));
  put(r, 'specs/QUAL-2/state.json', state('spec', { approvals: { spec: true } }));
  const by = Object.fromEntries(snapshot(r).tickets.map((t) => [t.ticket, t.waitingOnYou]));
  assert.equal(by['QUAL-1'], null);
  assert.equal(by['QUAL-2'], null);
});
