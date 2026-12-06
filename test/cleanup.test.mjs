import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpRoot, put } from './_helpers.mjs';
import { ticketOfFolder, candidates, hostsJunction } from '../cleanup.mjs';

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../cleanup.mjs');
// Tests that are not about the Done rule treat every merged ticket as Done unless they say otherwise.
const run = (root, env, ...args) => spawnSync('node', [cli, ...args], { env: { ...process.env, ORCH_ROOT: root, ORCH_DONE: env.ORCH_MERGED ?? '', ...env }, encoding: 'utf8' });

test('ticketOfFolder on the real folder names', () => {
  assert.equal(ticketOfFolder('wt-qual-1234-proof'), 'QUAL-1234');
  assert.equal(ticketOfFolder('wt-5678-proof'), 'QUAL-5678');
  assert.equal(ticketOfFolder('wt-app-4321'), 'QUAL-4321');
  assert.equal(ticketOfFolder('wt-skel-222'), null);
  assert.equal(ticketOfFolder('wt-ai-context-3111'), 'QUAL-3111');
});

test('candidates: merged and not open, not protected, known ticket', () => {
  const base = { worktrees: ['wt-qual-1', 'wt-qual-2', 'wt-qual-3', 'wt-skel-222'], specTickets: ['QUAL-1', 'QUAL-2'],
    mergedTickets: new Set(['QUAL-1', 'QUAL-2', 'QUAL-3']), openTickets: new Set(['QUAL-2']), protectedNames: new Set(['wt-qual-3']),
    doneTickets: new Set(['QUAL-1', 'QUAL-2', 'QUAL-3']) };
  const c = candidates(base);
  const names = c.map((x) => `${x.kind}:${x.name}`);
  assert.deepEqual(names, ['worktree:wt-qual-1', 'spec:QUAL-1']);
  // Merged is not enough: without Jira Done (still Ready for QA or In Test) nothing is a candidate.
  assert.deepEqual(candidates({ ...base, doneTickets: new Set() }), []);
  assert.deepEqual(candidates({ ...base, doneTickets: new Set(['QUAL-1']) }).map((x) => x.name), ['wt-qual-1', 'QUAL-1']);
});

test('hostsJunction sees a node_modules junction pointing into a folder', () => {
  const r = tmpRoot();
  const host = path.join(r, 'wt-host'); fs.mkdirSync(path.join(host, 'node_modules'), { recursive: true });
  const user = path.join(r, 'wt-user'); fs.mkdirSync(user);
  fs.symlinkSync(path.join(host, 'node_modules'), path.join(user, 'node_modules'), 'junction');
  fs.mkdirSync(path.join(r, 'wt-other'));
  assert.equal(hostsJunction(r, host), true);
  assert.equal(hostsJunction(r, path.join(r, 'wt-other')), false);
});

test('delete without --confirm removes nothing', () => {
  const r = tmpRoot(); fs.mkdirSync(path.join(r, 'wt-qual-77'));
  const o = run(r, { ORCH_MERGED: 'QUAL-77', ORCH_OPEN: '' }, 'delete', 'wt-qual-77');
  assert.equal(o.status, 0);
  assert.match(o.stdout, /would delete/);
  assert.ok(fs.existsSync(path.join(r, 'wt-qual-77')));
});

test('delete --confirm removes a merged candidate', () => {
  const r = tmpRoot(); fs.mkdirSync(path.join(r, 'wt-qual-77'));
  const o = run(r, { ORCH_MERGED: 'QUAL-77', ORCH_OPEN: '' }, 'delete', 'wt-qual-77', '--confirm');
  assert.equal(o.status, 0);
  assert.ok(!fs.existsSync(path.join(r, 'wt-qual-77')));
});

test('delete refuses protected, open-PR and junction-hosting folders', () => {
  const r = tmpRoot();
  for (const n of ['wt-qual-1', 'wt-qual-2', 'wt-qual-3']) fs.mkdirSync(path.join(r, n));
  put(r, 'orchestrator/protected.txt', 'wt-qual-1\n');
  fs.mkdirSync(path.join(r, 'wt-qual-3', 'node_modules'));
  const user = path.join(r, 'wt-user'); fs.mkdirSync(user);
  fs.symlinkSync(path.join(r, 'wt-qual-3', 'node_modules'), path.join(user, 'node_modules'), 'junction');
  const o = run(r, { ORCH_MERGED: 'QUAL-1,QUAL-2,QUAL-3', ORCH_OPEN: 'QUAL-2' }, 'delete', 'wt-qual-1', 'wt-qual-2', 'wt-qual-3', '--confirm');
  assert.equal(o.status, 1);
  for (const n of ['wt-qual-1', 'wt-qual-2', 'wt-qual-3']) assert.ok(fs.existsSync(path.join(r, n)), `${n} must survive`);
  assert.match(o.stdout, /protected/);
  assert.match(o.stdout, /not a candidate|open PR/);
  assert.match(o.stdout, /node_modules/);
});

test('deleting a candidate whose node_modules is a junction never touches the real target', () => {
  const r = tmpRoot();
  const host = path.join(r, 'elsewhere', 'node_modules');
  fs.mkdirSync(host, { recursive: true });
  fs.writeFileSync(path.join(host, 'keep.txt'), 'real');
  const wt = path.join(r, 'wt-qual-88');
  fs.mkdirSync(wt);
  fs.symlinkSync(host, path.join(wt, 'node_modules'), 'junction');
  const o = run(r, { ORCH_MERGED: 'QUAL-88', ORCH_OPEN: '' }, 'delete', 'wt-qual-88', '--confirm');
  assert.equal(o.status, 0);
  assert.ok(!fs.existsSync(wt), 'worktree folder is gone');
  assert.ok(fs.existsSync(path.join(host, 'keep.txt')), 'the junction target must survive');
});

test('a merged ticket that is not Done in Jira is refused and kept', () => {
  const r = tmpRoot(); fs.mkdirSync(path.join(r, 'wt-qual-55'));
  const o = run(r, { ORCH_MERGED: 'QUAL-55', ORCH_OPEN: '', ORCH_DONE: '' }, 'delete', 'wt-qual-55', '--confirm');
  assert.equal(o.status, 1);
  assert.match(o.stdout, /not a candidate/);
  assert.ok(fs.existsSync(path.join(r, 'wt-qual-55')));
});

test('scan without a Done list says so and lists nothing', () => {
  const r = tmpRoot(); fs.mkdirSync(path.join(r, 'wt-qual-55'));
  const o = run(r, { ORCH_MERGED: 'QUAL-55', ORCH_OPEN: '', ORCH_DONE: '' }, 'scan');
  assert.equal(o.status, 0);
  assert.match(o.stdout, /No Done list/);
  assert.match(o.stdout, /0 candidate/);
});

test('--done=... on the command line makes a merged ticket a candidate', () => {
  const r = tmpRoot(); fs.mkdirSync(path.join(r, 'wt-qual-55'));
  const o = run(r, { ORCH_MERGED: 'QUAL-55', ORCH_OPEN: '', ORCH_DONE: '' }, 'scan', '--done=QUAL-55');
  assert.match(o.stdout, /wt-qual-55/);
  assert.match(o.stdout, /1 candidate/);
});
