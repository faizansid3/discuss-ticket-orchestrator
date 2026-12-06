import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpRoot } from './_helpers.mjs';

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../orch.mjs');
const run = (root, ...args) => spawnSync('node', [cli, ...args], { env: { ...process.env, ORCH_ROOT: root }, encoding: 'utf8' });

test('full early path: start, blocked, approve, pass with Jira move, jira-done', () => {
  const r = tmpRoot();
  assert.equal(run(r, 'start', 'QUAL-1').status, 0);
  const blocked = run(r, 'check', 'QUAL-1');
  assert.equal(blocked.status, 1);
  assert.match(blocked.stdout, /BLOCKED.*brainstorm/);
  assert.equal(run(r, 'approve', 'QUAL-1', 'brainstorm').status, 0);
  const ok = run(r, 'check', 'QUAL-1');
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /PASSED brainstorm -> spec/);
  assert.match(ok.stdout, /JIRA: move QUAL-1 to "In Development"/);
  assert.equal(run(r, 'jira-done', 'QUAL-1').status, 0);
});
test('bad input exits 1 with a message', () => {
  const r = tmpRoot();
  assert.equal(run(r, 'approve', 'QUAL-1', 'brainstorm').status, 1); // no state yet
  run(r, 'start', 'QUAL-1');
  assert.match(run(r, 'approve', 'QUAL-1', 'bogus').stderr, /unknown approval/);
  assert.match(run(r, 'start', '../x').stderr, /ticket key/);
  assert.equal(run(r, 'nope', 'QUAL-1').status, 1);
});
