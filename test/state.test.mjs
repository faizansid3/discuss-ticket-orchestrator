import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpRoot, put } from './_helpers.mjs';
import { startTicket, loadState, advance, activeTicket } from '../state.mjs';

test('start creates state and marks the ticket active', () => {
  const r = tmpRoot();
  const s = startTicket(r, 'QUAL-1');
  assert.equal(s.stage, 'brainstorm');
  assert.equal(activeTicket(r), 'QUAL-1');
});
test('starting again resumes instead of resetting', () => {
  const r = tmpRoot();
  startTicket(r, 'QUAL-1');
  advance(r, 'QUAL-1');
  assert.equal(startTicket(r, 'QUAL-1').stage, 'spec');
});
test('leaving brainstorm queues the In Development Jira move', () => {
  const r = tmpRoot();
  startTicket(r, 'QUAL-1');
  const s = advance(r, 'QUAL-1');
  assert.equal(s.stage, 'spec');
  assert.equal(s.pendingJira, 'In Development');
});
test('corrupt state is reported, not thrown', () => {
  const r = tmpRoot();
  put(r, 'specs/QUAL-1/state.json', '{nope');
  assert.deepEqual(loadState(r, 'QUAL-1'), { corrupt: true });
});
test('unsafe ticket keys are rejected', () => {
  const r = tmpRoot();
  for (const k of ['../x', 'QUAL-1/..', 'qual-1', '']) assert.throws(() => startTicket(r, k), /ticket key/);
});
