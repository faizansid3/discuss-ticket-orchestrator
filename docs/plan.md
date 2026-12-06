# Ticket orchestrator (stage 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native, inline). Steps use checkbox syntax.

**Goal:** `/ticket QUAL-123` runs a fixed stage loop whose rules are re-injected by a hook and whose stage changes are blocked by gate scripts.

**Architecture:** Plain Node ES modules, no dependencies. `state.mjs` owns `specs/<T>/state.json`; `gate.mjs` returns the list of missing items for the current stage; `orch.mjs` is the CLI Claude calls; `hooks/inject.mjs` prints `card.md` plus the active ticket's stage at every session start (SessionStart also fires after a compact, so no separate PostCompact hook is needed).

**Tech Stack:** Node (built-in `node:test`, `node:fs`), Markdown, Claude Code project hook + slash command.

**Spec:** `E:\DiscussDev\orchestrator\docs\design.md`

## Global Constraints
- No npm dependencies; Node built-ins only.
- `card.md` stays at or under 350 words.
- A hook must never block a session: `inject.mjs` always exits 0 and prints nothing on error.
- Claude never types or stores a password; the card says so.
- `E:\DiscussDev` is not a git repo: there are no commit steps. Nothing is committed.
- Files are ASCII/LF; gate regexes must also accept CRLF input (Windows).
- Test command for every task (from `E:\DiscussDev\orchestrator`): `node --test "test/*.test.mjs"` (Node 24 rejects a bare directory; ruling 2026-12-06)

## Review Focus
- Ticket key `../x` or `QUAL-1/..`: must be rejected before any path is built (Task 1 test).
- `spec.md` saved with CRLF line endings: gate must still find ACs and TCs (Task 2 test).
- An AC id mentioned in prose, not as a heading: must not count as an AC (Task 2 test).
- Evidence card `TC-1.10` must not satisfy `TC-1.1` (Task 2 test).
- `approve` with an unknown name, or `check` on a ticket with no or corrupt state: clear message, non-zero exit (Task 3 test).

## File structure
| File | Responsibility |
|---|---|
| `orchestrator/state.mjs` | stages, Jira-on-leave table, load/save/start/advance state |
| `orchestrator/gate.mjs` | `checkGate(root, ticket)` returns missing items |
| `orchestrator/orch.mjs` | CLI: `start`, `check`, `approve`, `jira-done` |
| `orchestrator/hooks/inject.mjs` | SessionStart hook output |
| `orchestrator/card.md` | the always-injected rules card |
| `orchestrator/test/*.test.mjs` | tests; `_helpers.mjs` shared temp-dir helpers |
| `.claude/settings.json` | registers the hook for this workspace only |
| `.claude/commands/ticket.md` | the `/ticket` command |
| `orchestrator/LESSONS.md` | lessons log (format only in stage 1) |

---

### Task 1: State module

**Files:** Create `orchestrator/state.mjs`, `orchestrator/test/_helpers.mjs`, `orchestrator/test/state.test.mjs`

**Interfaces:**
- Produces: `STAGES`, `JIRA_ON_LEAVE`, `dirFor(root,t)`, `loadState(root,t)` (null if missing, `{corrupt:true}` if unparseable), `saveState(root,t,s)`, `startTicket(root,t)`, `activeTicket(root)`, `advance(root,t)`.

- [ ] **Step 0: Confirm Node exists.** Run `node --version`. Expected: v18 or newer. If missing, stop and tell Faizan.

- [ ] **Step 1: Write helpers and failing test**

`orchestrator/test/_helpers.mjs`:
```js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const tmpRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'orch-'));
export const put = (root, rel, text) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
```

`orchestrator/test/state.test.mjs`:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
```

- [ ] **Step 2: Run, expect FAIL** (`Cannot find module '../state.mjs'`).

- [ ] **Step 3: Implement `orchestrator/state.mjs`**
```js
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
```
- [ ] **Step 4: Run, expect PASS** (5 tests).

---

### Task 2: Gate module

**Files:** Create `orchestrator/gate.mjs`, `orchestrator/test/gate.test.mjs`

**Interfaces:**
- Consumes: `dirFor`, `loadState` (Task 1).
- Produces: `specIds(text)` returns `{acs:string[], tcs:{id,ac}[]}`; `checkGate(root, t)` returns `string[]` of problems (empty = pass).
- Spec file format the gate expects: AC headings `## AC-1 title`; TC headings `### TC-1.1 (proves AC-1)`. Evidence format: one `<section data-tc="TC-1.1">` per TC containing an `<img` or an element with `class="transcript"`. FEATURE file lines: `RED: ...FAIL...`, `GREEN: ...PASS...`, `I18N: ...PASS...`, `A11Y: ...PASS...`, plus a non-empty `## Review` section. PR body (`specs/<T>/pr-body.md`) has `## Security` and `## Implementation plan`.
- Limit (stated honestly): gates check that evidence is recorded, not that it is true. Claude must paste real output.

- [ ] **Step 1: Write the failing test** `orchestrator/test/gate.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpRoot, put } from './_helpers.mjs';
import { startTicket, saveState } from '../state.mjs';
import { checkGate } from '../gate.mjs';

const T = 'QUAL-1';
const at = (root, stage, approvals = {}) => {
  startTicket(root, T);
  saveState(root, T, { ticket: T, stage, approvals, pendingJira: null });
};
const SPEC = '## AC-1 a\n### TC-1.1 (proves AC-1)\n';
const has = (list, re) => list.some((m) => re.test(m));

test('no state or corrupt state blocks', () => {
  const r = tmpRoot();
  assert.ok(has(checkGate(r, T), /state/));
  put(r, `specs/${T}/state.json`, '{x');
  assert.ok(has(checkGate(r, T), /corrupt/));
});
test('brainstorm needs approval', () => {
  const r = tmpRoot(); at(r, 'brainstorm');
  assert.ok(has(checkGate(r, T), /approved the brainstorm/));
  at(r, 'brainstorm', { brainstorm: true });
  assert.deepEqual(checkGate(r, T), []);
});
test('spec: missing file, AC without TC, unapproved', () => {
  const r = tmpRoot(); at(r, 'spec', { spec: true });
  assert.ok(has(checkGate(r, T), /spec\.md does not exist/));
  put(r, `specs/${T}/spec.md`, '## AC-1 a\n## AC-2 b\n### TC-1.1 (proves AC-1)\n');
  assert.deepEqual(checkGate(r, T).filter((m) => /AC-2/.test(m)).length, 1);
  put(r, `specs/${T}/spec.md`, SPEC);
  at(r, 'spec');
  assert.ok(has(checkGate(r, T), /approved the spec/));
});
test('spec: CRLF file passes and prose mentions are not ACs', () => {
  const r = tmpRoot(); at(r, 'spec', { spec: true });
  put(r, `specs/${T}/spec.md`, '## AC-1 a\r\nsee AC-9 in the old page\r\n### TC-1.1 (proves AC-1)\r\n');
  assert.deepEqual(checkGate(r, T), []);
});
test('build needs RED FAIL, GREEN/I18N/A11Y PASS lines', () => {
  const r = tmpRoot(); at(r, 'build');
  assert.ok(has(checkGate(r, T), /FEATURE-QUAL-1\.md does not exist/));
  put(r, 'FEATURE-QUAL-1.md', 'RED: 1 FAIL\nGREEN: 5 PASS\n');
  assert.equal(checkGate(r, T).length, 2);
  put(r, 'FEATURE-QUAL-1.md', 'RED: 1 FAIL\nGREEN: 5 PASS\nI18N: 6 locales PASS\nA11Y: axe PASS\n');
  assert.deepEqual(checkGate(r, T), []);
});
test('review needs a non-empty Review section', () => {
  const r = tmpRoot(); at(r, 'review');
  put(r, 'FEATURE-QUAL-1.md', '## Review\n');
  assert.equal(checkGate(r, T).length, 1);
  put(r, 'FEATURE-QUAL-1.md', '## Review\nfixed two findings\n');
  assert.deepEqual(checkGate(r, T), []);
});
test('prove: card per TC with image or transcript; TC-1.10 is not TC-1.1', () => {
  const r = tmpRoot(); at(r, 'prove');
  put(r, `specs/${T}/spec.md`, SPEC);
  assert.ok(has(checkGate(r, T), /evidence\.html does not exist/));
  put(r, `specs/${T}/evidence.html`, '<section data-tc="TC-1.10"><img src="x"></section>');
  assert.ok(has(checkGate(r, T), /no card for TC-1\.1/));
  put(r, `specs/${T}/evidence.html`, '<section data-tc="TC-1.1">text only</section>');
  assert.ok(has(checkGate(r, T), /no screenshot/));
  put(r, `specs/${T}/evidence.html`, '<section data-tc="TC-1.1"><img src="x"></section>');
  assert.deepEqual(checkGate(r, T), []);
  put(r, `specs/${T}/evidence.html`, '<section data-tc="TC-1.1"><pre class="transcript">ok</pre></section>');
  assert.deepEqual(checkGate(r, T), []);
});
test('pr needs both sections and approval; merge needs approval; done blocks', () => {
  const r = tmpRoot(); at(r, 'pr', { pr: true });
  put(r, `specs/${T}/pr-body.md`, '## Security\nnone\n');
  assert.ok(has(checkGate(r, T), /Implementation plan/));
  put(r, `specs/${T}/pr-body.md`, '## Security\nnone\n## Implementation plan\nx\n');
  assert.deepEqual(checkGate(r, T), []);
  at(r, 'merge');
  assert.ok(has(checkGate(r, T), /merge it/));
  at(r, 'done');
  assert.ok(has(checkGate(r, T), /already done/));
});
```
- [ ] **Step 2: Run, expect FAIL** (module missing).
- [ ] **Step 3: Implement `orchestrator/gate.mjs`**
```js
import fs from 'node:fs';
import path from 'node:path';
import { dirFor, loadState } from './state.mjs';

const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };

// ACs and TCs are headings only, so an "AC-9" mentioned in prose never counts.
export function specIds(text) {
  const acs = [...text.matchAll(/^#{2,3}\s+(AC-\d+)\b/gm)].map((m) => m[1]);
  const tcs = [...text.matchAll(/^#{2,3}\s+(TC-[\d.]+)\s*\(proves (AC-\d+)\)/gim)].map((m) => ({ id: m[1], ac: m[2] }));
  return { acs, tcs };
}
const line = (feature, key, word) => new RegExp(`^${key}:.*\\b${word}\\b`, 'm').test(feature);

// Each check gets { state, dir, feature } and returns a list of problems.
const CHECKS = {
  brainstorm: ({ state }) => (state.approvals.brainstorm ? [] : ['Faizan has not approved the brainstorm plan (after his yes in chat run: orch approve <T> brainstorm)']),
  spec: ({ state, dir }) => {
    const text = read(path.join(dir, 'spec.md'));
    if (text === null) return ['spec.md does not exist'];
    const { acs, tcs } = specIds(text);
    const out = [];
    if (!acs.length) out.push('spec.md has no "## AC-n" headings');
    for (const ac of acs) if (!tcs.some((t) => t.ac === ac)) out.push(`${ac} has no test case ("### TC-n.m (proves ${ac})")`);
    if (!state.approvals.spec) out.push('Faizan has not approved the spec');
    return out;
  },
  build: ({ feature }) => {
    if (feature === null) return ['FEATURE-<T>.md does not exist'];
    return [['RED', 'FAIL'], ['GREEN', 'PASS'], ['I18N', 'PASS'], ['A11Y', 'PASS']]
      .filter(([k, w]) => !line(feature, k, w))
      .map(([k, w]) => `FEATURE file lacks a "${k}: ... ${w} ..." line with real output`);
  },
  review: ({ feature }) => (/^## Review[ \t]*\r?\n+\S/m.test(feature ?? '') ? [] : ['FEATURE file has no non-empty "## Review" section']),
  prove: ({ dir }) => {
    const ev = read(path.join(dir, 'evidence.html'));
    if (ev === null) return ['evidence.html does not exist'];
    const cards = ev.split('<section data-tc="').slice(1);
    return specIds(read(path.join(dir, 'spec.md')) ?? '').tcs.flatMap(({ id }) => {
      const card = cards.find((c) => c.startsWith(`${id}"`)); // the closing quote stops TC-1.10 matching TC-1.1
      if (!card) return [`evidence.html has no card for ${id}`];
      return /<img\b|class="transcript"/.test(card) ? [] : [`${id} card has no screenshot or transcript`];
    });
  },
  pr: ({ state, dir }) => {
    const body = read(path.join(dir, 'pr-body.md'));
    if (body === null) return ['pr-body.md does not exist'];
    const out = ['## Security', '## Implementation plan'].filter((h) => !body.includes(h)).map((h) => `pr-body.md lacks "${h}"`);
    if (!state.approvals.pr) out.push('Faizan has not approved opening the PR');
    return out;
  },
  merge: ({ state }) => (state.approvals.merge ? [] : ['Faizan has not said "merge it"']),
};

export function checkGate(root, t) {
  const state = loadState(root, t);
  if (!state) return ['no state: run orch start first'];
  if (state.corrupt) return ['state.json is corrupt: rebuild it from specs/<T>/, do not guess the stage'];
  if (state.stage === 'done') return ['ticket is already done'];
  const feature = read(path.join(root, `FEATURE-${t}.md`));
  return CHECKS[state.stage]({ state, dir: dirFor(root, t), feature });
}
```
- [ ] **Step 4: Run, expect PASS.** If a case fails, fix the regex, not the test.

---

### Task 3: CLI

**Files:** Create `orchestrator/orch.mjs`, `orchestrator/test/orch.test.mjs`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces: `node orchestrator/orch.mjs <start|check|approve|jira-done> <TICKET> [name]`. Exit 0 on success, 1 on blocked or bad input. Env `ORCH_ROOT` overrides the root (tests).

- [ ] **Step 1: Failing test** `orchestrator/test/orch.test.mjs`
```js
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
```
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement `orchestrator/orch.mjs`**
```js
#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTicket, loadState, saveState, advance } from './state.mjs';
import { checkGate } from './gate.mjs';

const root = process.env.ORCH_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, t, arg] = process.argv.slice(2);
// Approvals exist only for the human stops; Claude runs approve ONLY after Faizan's yes in chat.
const APPROVALS = ['brainstorm', 'spec', 'pr', 'merge'];
const fail = (msg) => { console.error(msg); process.exit(1); };

try {
  if (cmd === 'start') {
    const s = startTicket(root, t);
    console.log(`ACTIVE ${t}: stage ${s.stage}`);
  } else if (cmd === 'check') {
    const missing = checkGate(root, t);
    if (missing.length) {
      const stage = loadState(root, t)?.stage ?? '?';
      missing.forEach((m) => console.log(`BLOCKED (${stage}): ${m}`));
      process.exit(1);
    }
    const from = loadState(root, t).stage;
    const s = advance(root, t);
    console.log(`PASSED ${from} -> ${s.stage}`);
    if (s.pendingJira) console.log(`JIRA: move ${t} to "${s.pendingJira}", then run: orch jira-done ${t}`);
  } else if (cmd === 'approve') {
    if (!APPROVALS.includes(arg)) fail(`unknown approval "${arg}" (use: ${APPROVALS.join(', ')})`);
    const s = loadState(root, t);
    if (!s || s.corrupt) fail('no usable state: run start first');
    s.approvals[arg] = true;
    saveState(root, t, s);
    console.log(`approved ${arg} for ${t}`);
  } else if (cmd === 'jira-done') {
    const s = loadState(root, t);
    if (!s || s.corrupt) fail('no usable state');
    s.pendingJira = null;
    saveState(root, t, s);
    console.log('pending Jira move cleared');
  } else {
    fail('usage: orch <start|check|approve|jira-done> <TICKET> [name]');
  }
} catch (e) {
  fail(e.message);
}
```
- [ ] **Step 4: Run, expect PASS.** Note `process.exit(1)` inside `try` is fine (it does not throw).

---

### Task 4: Card, hook, registration

**Files:** Create `orchestrator/card.md`, `orchestrator/hooks/inject.mjs`, `orchestrator/test/inject.test.mjs`, `.claude/settings.json`

**Interfaces:**
- Consumes: `activeTicket`, `loadState` (Task 1).
- Produces: stdout text = card + one status line; always exit 0.

- [ ] **Step 1: Failing test** `orchestrator/test/inject.test.mjs`
```js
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
```
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Create `orchestrator/card.md`**
```markdown
# Ticket loop card (re-injected every session start and after every compact)

Full manual: E:\DiscussDev\PRACTICES.md. If this card and PRACTICES.md differ, PRACTICES.md wins.

**Loop:** brainstorm -> spec -> build -> review -> prove -> pr -> merge. Only start tickets that are Ready.
Drive it with `node E:/DiscussDev/orchestrator/orch.mjs check <TICKET>`; a stage is not done until that passes.

**Stop in chat and show Faizan, with open questions, at:**
1. after brainstorm (plan), 2. after spec (ACs + test cases), 3. before opening the PR (evidence, tests, security),
4. before any Jira or GitHub comment (draft first), 5. before a merge (only on "merge it").
Run `orch approve` only after his yes in chat.

**Jira:** Claude moves statuses and says which move it made. `check` prints the move; do it, then `orch jira-done`.

**Hard rules**
- No agents or workflows unless Faizan asks. Be token-lean; quality is never traded for tokens.
- Never type, ask for, store or write down a password. Faizan signs in when the browser pane asks.
- Failing test first. i18n in all six locales and axe WCAG 2.2 AA tests on every change.
- Security pass on the diff when it touches auth, SQL, input, secrets, files or deletes.
- Prove every test case live in the browser with a screenshot; one evidence.html.
- Never merge unless told "merge it". Check the PR base branch first.
- Report faithfully: failing output is shown, skipped steps are named, nothing unverified is called working.

**Lessons:** every bug fixed, review comment, CI or Sonar failure gets one line in orchestrator/LESSONS.md.
```
- [ ] **Step 4: Create `orchestrator/hooks/inject.mjs`**
```js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { activeTicket, loadState } from '../state.mjs';

// SessionStart hook (fires on startup, resume, clear and after a compact). stdout is added to
// Claude's context. It must never throw or block: any error prints nothing and exits 0.
try {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = process.env.ORCH_ROOT ?? path.resolve(here, '..', '..');
  const card = fs.readFileSync(path.join(here, '..', 'card.md'), 'utf8');
  const t = activeTicket(root);
  let status = 'No active ticket. Start one with /ticket <KEY>.';
  if (t) {
    const s = loadState(root, t);
    if (!s) status = `ACTIVE ticket ${t} has no state file: run orch start ${t}.`;
    else if (s.corrupt) status = `State for ${t} is corrupt: rebuild it from specs/${t}/ and do not guess the stage.`;
    else status = `ACTIVE TICKET ${t}: stage "${s.stage}".${s.pendingJira ? ` PENDING JIRA MOVE: ${s.pendingJira}.` : ''} Gate: node E:/DiscussDev/orchestrator/orch.mjs check ${t}`;
  }
  process.stdout.write(`${card}\n\n${status}\n`);
} catch {
  // stay silent
}
process.exit(0);
```
- [ ] **Step 5: Run tests, expect PASS.**
- [ ] **Step 6: Register the hook for this workspace only.** Create `E:\DiscussDev\.claude\settings.json`:
```json
{
  "hooks": {
    "SessionStart": [
      { "matcher": "", "hooks": [ { "type": "command", "command": "node E:/DiscussDev/orchestrator/hooks/inject.mjs" } ] }
    ]
  }
}
```
(The existing `settings.local.json` is left untouched.)

---

### Task 5: `/ticket` command, lessons file, practices pointer

**Files:** Create `.claude/commands/ticket.md`, `orchestrator/LESSONS.md`; Modify `PRACTICES.md` (one line near the top)

- [ ] **Step 1: Create `E:\DiscussDev\.claude\commands\ticket.md`**
```markdown
---
description: Start or resume the ticket loop for a Jira ticket
argument-hint: QUAL-1234
---
Ticket: $ARGUMENTS

1. Run `node E:/DiscussDev/orchestrator/orch.mjs start $ARGUMENTS` (it resumes if the ticket was started before).
2. Read the Jira ticket. If its status is not Ready (New or In Draft), stop and ask Faizan before going on.
3. Work the current stage as the card says. Use superpowers brainstorming -> writing-plans -> executing-plans; no agents.
4. When the stage's work is done, run `orch check`. If BLOCKED, fix the listed items; do not argue with the gate.
5. At each human stop, show the result and the open questions in chat and wait. Run `orch approve` only after his yes.
6. After a PASSED line with a JIRA line, make that Jira move yourself, say which move you made, run `orch jira-done`.
7. Log any bug fixed or review finding in orchestrator/LESSONS.md.
```
- [ ] **Step 2: Create `orchestrator/LESSONS.md`**
```markdown
# Lessons (one line each; promoted into gate checks in stage 2 when a category recurs)

Format: `YYYY-MM-DD | TICKET | source (bug|review-high|review-med|review-low|ci|sonar) | category | what went wrong | stage that should have caught it`
```
- [ ] **Step 3: Add a pointer to `PRACTICES.md`** after the Theme paragraph: `The ticket loop is enforced by E:\DiscussDev\orchestrator\ (card, gates, hook); start with /ticket <KEY>.`
- [ ] **Step 4: Full run.** `node --test E:/DiscussDev/orchestrator/test`. Expected: all tests pass, 0 fail. Paste the real summary line into the wrap-up.
- [ ] **Step 5: Live hook check (needs Faizan).** Start a fresh session in `E:\DiscussDev` and confirm the card appears; then run `/compact` and confirm it reappears. Report the result as seen, not assumed.
- [ ] **Step 6: Dry run.** `node orchestrator/orch.mjs start QUAL-0` in a temp copy of the root (`ORCH_ROOT`), check, and delete the temp folder, so no fake ticket lands in `specs\`.
