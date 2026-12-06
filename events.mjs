import fs from 'node:fs';
import path from 'node:path';
import { dirFor } from './state.mjs';

// Append-only record of what happened to a ticket: specs/<T>/events.jsonl, one JSON object per line.
// Written by orch.mjs (start, check, approve, note, jira-done); read by ui/server.mjs for the live view.
// The gates never read it, so a missing or damaged log can never block or unblock a stage.
const fileFor = (root, t) => path.join(dirFor(root, t), 'events.jsonl');

// type: start | stage | issue | approval | activity | jira. stage = stage current when it happened.
export function logEvent(root, t, ev) {
  fs.mkdirSync(dirFor(root, t), { recursive: true });
  fs.appendFileSync(fileFor(root, t), JSON.stringify({ ts: new Date().toISOString(), ...ev }) + '\n');
}

// seq is the 1-based line number, so a damaged line is skipped without renumbering the rest.
export function readEvents(root, t) {
  let text;
  try { text = fs.readFileSync(fileFor(root, t), 'utf8'); } catch { return []; }
  const out = [];
  text.split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    try { out.push({ seq: i + 1, ...JSON.parse(l) }); } catch { /* skip bad line */ }
  });
  return out;
}

// Facts the page needs, derived only from recorded events (never guessed):
// - stageTimes: when each stage started/ended, from 'stage' events (the first stage starts at ticket start)
// - nowDoing: newest 'note' activity in the current stage; cleared when the stage changes
// - outstanding: items from the newest blocked check in the current stage; cleared when the stage changes
export function summarize(events, stage) {
  const s = { startedAt: null, doneAt: null, stageTimes: {}, nowDoing: null, outstanding: null };
  if (!events.length) return s;
  s.startedAt = events[0].ts;
  const first = events[0].stage;
  if (first) s.stageTimes[first] = { start: events[0].ts, end: null };
  let lastStageSeq = 0;
  for (const e of events) {
    if (e.type !== 'stage') continue;
    if (s.stageTimes[e.from]) s.stageTimes[e.from].end = e.ts;
    s.stageTimes[e.to] = { start: e.ts, end: null };
    lastStageSeq = e.seq;
    if (e.to === 'done') s.doneAt = e.ts;
  }
  for (const e of events) {
    if (e.seq < lastStageSeq) continue;
    if (e.type === 'activity') s.nowDoing = { text: e.text, ts: e.ts };
    if (e.type === 'issue') s.outstanding = { items: e.detail ?? [], ts: e.ts };
  }
  return s;
}
