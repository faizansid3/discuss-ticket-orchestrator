import fs from 'node:fs';
import path from 'node:path';

export const STAGES = ['brainstorm', 'spec', 'build', 'review', 'prove', 'pr', 'merge', 'done'];
// Jira status Claude sets when LEAVING a stage (PRACTICES section 1 table).
export const JIRA_ON_LEAVE = { brainstorm: 'In Development', pr: 'In Review', merge: 'Ready for QA' };

// Keys become folder names; reject anything that could escape specs/.
const assertKey = (t) => {
  if (!/^[A-Z]+-\d+$/.test(t ?? '')) throw new Error(`bad ticket key: expected like QUAL-123, got "${t}"`);
};
export const dirFor = (root, t) => { assertKey(t); return path.join(root, 'specs', t); };
const fileFor = (root, t) => path.join(dirFor(root, t), 'state.json');
const activeFile = (root) => path.join(root, 'specs', 'ACTIVE');

export function loadState(root, t) {
  try { return JSON.parse(fs.readFileSync(fileFor(root, t), 'utf8')); }
  catch (e) { return e.code === 'ENOENT' ? null : { corrupt: true }; }
}
export function saveState(root, t, s) {
  fs.mkdirSync(dirFor(root, t), { recursive: true });
  fs.writeFileSync(fileFor(root, t), JSON.stringify({ ...s, updated: new Date().toISOString() }, null, 2));
}
export function startTicket(root, t) {
  const old = loadState(root, t);
  const s = old && !old.corrupt ? old : { ticket: t, stage: 'brainstorm', approvals: {}, pendingJira: null };
  saveState(root, t, s);
  fs.writeFileSync(activeFile(root), t);
  return s;
}
export function activeTicket(root) {
  try { return fs.readFileSync(activeFile(root), 'utf8').trim() || null; } catch { return null; }
}
// Called only by orch.mjs after the gate passed.
export function advance(root, t) {
  const s = loadState(root, t);
  s.pendingJira = JIRA_ON_LEAVE[s.stage] ?? null;
  s.stage = STAGES[STAGES.indexOf(s.stage) + 1];
  saveState(root, t, s);
  return s;
}
