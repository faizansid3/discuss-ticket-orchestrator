import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpRoot, put } from './_helpers.mjs';
import { logEvent, readEvents, summarize } from '../events.mjs';

const ORCH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'orch.mjs');
const run = (root, ...a) => spawnSync('node', [ORCH, ...a], { env: { ...process.env, ORCH_ROOT: root }, encoding: 'utf8' });

test('logEvent appends with seq and ts; readEvents skips bad lines but keeps numbering', () => {
  const r = tmpRoot();
  logEvent(r, 'QUAL-1', { type: 'start', stage: 'brainstorm', text: 'Ticket started' });
  fs.appendFileSync(path.join(r, 'specs/QUAL-1/events.jsonl'), 'garbage\n');
  logEvent(r, 'QUAL-1', { type: 'activity', stage: 'brainstorm', text: 'Reading Jira' });
  const ev = readEvents(r, 'QUAL-1');
  assert.deepEqual(ev.map((e) => e.seq), [1, 3]);
  assert.equal(ev[1].text, 'Reading Jira');
  assert.match(ev[0].ts, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual(readEvents(r, 'QUAL-9'), []);
});

test('orch logs start, blocked check, approval, passed stage, note, jira-done', () => {
  const r = tmpRoot();
  run(r, 'start', 'QUAL-1');
  run(r, 'check', 'QUAL-1'); // blocked: not approved
  run(r, 'note', 'QUAL-1', 'Drafting the plan');
  run(r, 'approve', 'QUAL-1', 'brainstorm');
  const ok = run(r, 'check', 'QUAL-1');
  assert.match(ok.stdout, /PASSED brainstorm -> spec/);
  run(r, 'jira-done', 'QUAL-1');
  const ev = readEvents(r, 'QUAL-1');
  assert.deepEqual(ev.map((e) => e.type), ['start', 'issue', 'activity', 'approval', 'stage', 'jira']);
  assert.match(ev[1].detail[0], /approved the brainstorm/);
  assert.deepEqual([ev[4].from, ev[4].to], ['brainstorm', 'spec']);
  assert.equal(ev[2].text, 'Drafting the plan');
});

test('note without text is refused and logs nothing', () => {
  const r = tmpRoot();
  run(r, 'start', 'QUAL-1');
  assert.equal(run(r, 'note', 'QUAL-1', '').status, 1);
  assert.equal(readEvents(r, 'QUAL-1').length, 1);
});

const ev = (seq, ts, o) => ({ seq, ts, stage: 'x', text: '', ...o });

test('summarize: times, durations, now-doing, outstanding', () => {
  const events = [
    ev(1, '2026-12-07T10:00:00Z', { type: 'start', stage: 'brainstorm' }),
    ev(2, '2026-12-07T10:10:00Z', { type: 'stage', from: 'brainstorm', to: 'spec' }),
    ev(3, '2026-12-07T10:12:00Z', { type: 'activity', text: 'Writing ACs' }),
    ev(4, '2026-12-07T10:15:00Z', { type: 'issue', detail: ['spec.md does not exist'] }),
  ];
  const s = summarize(events, 'spec');
  assert.equal(s.startedAt, '2026-12-07T10:00:00Z');
  assert.equal(s.doneAt, null);
  assert.deepEqual(s.stageTimes.brainstorm, { start: '2026-12-07T10:00:00Z', end: '2026-12-07T10:10:00Z' });
  assert.deepEqual(s.stageTimes.spec, { start: '2026-12-07T10:10:00Z', end: null });
  assert.equal(s.nowDoing.text, 'Writing ACs');
  assert.deepEqual(s.outstanding.items, ['spec.md does not exist']);
});

test('summarize: a stage change clears outstanding and nowDoing; done sets doneAt; empty is safe', () => {
  const events = [
    ev(1, '2026-12-07T10:00:00Z', { type: 'start' }),
    ev(2, '2026-12-07T10:01:00Z', { type: 'activity', text: 'old' }),
    ev(3, '2026-12-07T10:02:00Z', { type: 'issue', detail: ['a'] }),
    ev(4, '2026-12-07T10:03:00Z', { type: 'stage', from: 'merge', to: 'done' }),
  ];
  const s = summarize(events, 'done');
  assert.equal(s.outstanding, null);
  assert.equal(s.nowDoing, null);
  assert.equal(s.doneAt, '2026-12-07T10:03:00Z');
  const e = summarize([], 'spec');
  assert.deepEqual(e, { startedAt: null, doneAt: null, stageTimes: {}, nowDoing: null, outstanding: null });
});
