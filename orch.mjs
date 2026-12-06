#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTicket, loadState, saveState, advance } from './state.mjs';
import { checkGate } from './gate.mjs';
import { logEvent } from './events.mjs';

const root = process.env.ORCH_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, t, arg] = process.argv.slice(2);
const cap = (x) => x[0].toUpperCase() + x.slice(1);
// Approvals exist only for the human stops; Claude runs approve ONLY after Faizan's yes in chat.
const APPROVALS = ['brainstorm', 'spec', 'pr', 'merge'];
const fail = (msg) => { console.error(msg); process.exit(1); };

try {
  if (cmd === 'start') {
    const s = startTicket(root, t);
    logEvent(root, t, { type: 'start', stage: s.stage, text: 'Ticket started or resumed' });
    console.log(`ACTIVE ${t}: stage ${s.stage}`);
  } else if (cmd === 'check') {
    const missing = checkGate(root, t);
    if (missing.length) {
      const stage = loadState(root, t)?.stage ?? '?';
      missing.forEach((m) => console.log(`BLOCKED (${stage}): ${m}`));
      if (stage !== '?') logEvent(root, t, { type: 'issue', stage, text: `${cap(stage)} check blocked: ${missing.length} item(s) outstanding`, detail: missing });
      process.exit(1);
    }
    const from = loadState(root, t).stage;
    const s = advance(root, t);
    logEvent(root, t, { type: 'stage', stage: s.stage, from, to: s.stage, text: `${cap(from)} complete, now ${cap(s.stage)}` });
    console.log(`PASSED ${from} -> ${s.stage}`);
    if (s.pendingJira) console.log(`JIRA: move ${t} to "${s.pendingJira}", then run: orch jira-done ${t}`);
  } else if (cmd === 'approve') {
    if (!APPROVALS.includes(arg)) fail(`unknown approval "${arg}" (use: ${APPROVALS.join(', ')})`);
    const s = loadState(root, t);
    if (!s || s.corrupt) fail('no usable state: run start first');
    s.approvals[arg] = true;
    saveState(root, t, s);
    logEvent(root, t, { type: 'approval', stage: s.stage, text: `Faizan approved: ${arg}` });
    console.log(`approved ${arg} for ${t}`);
  } else if (cmd === 'jira-done') {
    const s = loadState(root, t);
    if (!s || s.corrupt) fail('no usable state');
    s.pendingJira = null;
    saveState(root, t, s);
    logEvent(root, t, { type: 'jira', stage: s.stage, text: 'Jira status updated' });
    console.log('pending Jira move cleared');
  } else if (cmd === 'note') {
    // Claude says in plain words what it is doing now; the live page shows the newest note of the stage.
    const s = loadState(root, t);
    if (!s || s.corrupt) fail('no usable state: run start first');
    if (!arg || !arg.trim()) fail('usage: orch note <TICKET> "what you are doing"');
    logEvent(root, t, { type: 'activity', stage: s.stage, text: arg.trim() });
    console.log('noted');
  } else {
    fail('usage: orch <start|check|approve|jira-done|note> <TICKET> [name|text]');
  }
} catch (e) {
  fail(e.message);
}
