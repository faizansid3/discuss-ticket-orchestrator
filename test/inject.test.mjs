import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpRoot, put } from './_helpers.mjs';
import { startTicket, advance } from '../state.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const hook = path.resolve(here, '../hooks/inject.mjs');
const run = (root) => spawnSync('node', [hook], { env: { ...process.env, ORCH_ROOT: root }, encoding: 'utf8' });

test('card is at most 350 words', () => {
  const words = fs.readFileSync(path.resolve(here, '../card.md'), 'utf8').split(/\s+/).filter(Boolean).length;
  assert.ok(words <= 350, `card has ${words} words`);
});
test('no active ticket still prints the card', () => {
  const o = run(tmpRoot());
  assert.equal(o.status, 0);
  assert.match(o.stdout, /No active ticket/);
  assert.match(o.stdout, /password/);
});
test('active ticket shows stage and pending Jira move', () => {
  const r = tmpRoot();
  startTicket(r, 'QUAL-1');
  advance(r, 'QUAL-1');
  const o = run(r);
  assert.match(o.stdout, /QUAL-1.*stage "spec"/);
  assert.match(o.stdout, /PENDING JIRA MOVE: In Development/);
});
test('corrupt state says so and never crashes the hook', () => {
  const r = tmpRoot();
  startTicket(r, 'QUAL-1');
  put(r, 'specs/QUAL-1/state.json', '{x');
  const o = run(r);
  assert.equal(o.status, 0);
  assert.match(o.stdout, /corrupt/);
});
