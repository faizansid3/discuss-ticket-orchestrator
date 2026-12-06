import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpRoot } from './_helpers.mjs';

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lessons-cli.mjs');
const run = (root, ...args) => spawnSync('node', [cli, ...args], { env: { ...process.env, ORCH_ROOT: root }, encoding: 'utf8' });

test('add, tag, report round trip', () => {
  const r = tmpRoot();
  const added = run(r, 'add', 'QUAL-5', 'bug', 'forgot', 'case', 'sensitivity');
  assert.equal(added.status, 0);
  const id = added.stdout.match(/added (m\d+)/)[1];
  assert.equal(run(r, 'tag', id, 'case-sensitivity', 'nonsense').status, 1);
  assert.equal(run(r, 'tag', id, 'case-sensitivity', 'build').status, 0);
  const rep = run(r, 'report');
  assert.equal(rep.status, 0);
  assert.match(rep.stdout, /case-sensitivity.*1 ticket/);
});

test('bad input exits 1', () => {
  const r = tmpRoot();
  assert.equal(run(r, 'add', '../x', 'bug', 'text').status, 1);
  assert.equal(run(r, 'add', 'QUAL-5', 'weird', 'text').status, 1);
  assert.equal(run(r, 'nope').status, 1);
});
