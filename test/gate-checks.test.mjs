import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpRoot, put } from './_helpers.mjs';
import { startTicket, saveState } from '../state.mjs';
import { checkGate } from '../gate.mjs';

const T = 'QUAL-1';
const at = (root, stage) => {
  startTicket(root, T);
  saveState(root, T, { ticket: T, stage, approvals: {}, pendingJira: null });
};
const GOOD = 'RED: 1 FAIL\nGREEN: 5 PASS\nI18N: PASS\nA11Y: PASS\n';
const has = (list, re) => list.some((m) => re.test(m));

test('promoted build check blocks until CHECKED line exists', () => {
  const r = tmpRoot(); at(r, 'build');
  put(r, 'orchestrator/checks.md', '- c1 [build] check case sensitivity (category: x)\n');
  put(r, 'FEATURE-QUAL-1.md', GOOD);
  assert.ok(has(checkGate(r, T), /promoted check c1 not recorded/));
  put(r, 'FEATURE-QUAL-1.md', `${GOOD}CHECKED: c1 tried Upper and lower\n`);
  assert.deepEqual(checkGate(r, T), []);
});
test('c10 does not satisfy c1', () => {
  const r = tmpRoot(); at(r, 'build');
  put(r, 'orchestrator/checks.md', '- c1 [build] a (category: x)\n');
  put(r, 'FEATURE-QUAL-1.md', `${GOOD}CHECKED: c10 other\n`);
  assert.ok(has(checkGate(r, T), /promoted check c1 not recorded/));
});
test('a check for another stage does not affect this gate', () => {
  const r = tmpRoot(); at(r, 'build');
  put(r, 'orchestrator/checks.md', '- c1 [review] a (category: x)\n');
  put(r, 'FEATURE-QUAL-1.md', GOOD);
  assert.deepEqual(checkGate(r, T), []);
});
test('missing FEATURE file still lists the promoted check', () => {
  const r = tmpRoot(); at(r, 'build');
  put(r, 'orchestrator/checks.md', '- c1 [build] a (category: x)\n');
  assert.ok(has(checkGate(r, T), /promoted check c1/));
});
