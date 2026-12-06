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
  const base = CHECKS[state.stage]({ state, dir: dirFor(root, t), feature });
  // Promoted checks (stage 2): each one for this stage needs a "CHECKED: cN ..." line. The word
  // boundary stops "c10" from satisfying "c1". The gate verifies it was recorded, not that it is true.
  const extra = promotedChecks(root, state.stage)
    .filter(({ id }) => !new RegExp(`^CHECKED:\\s*${id}\\b`, 'm').test(feature ?? ''))
    .map(({ id, text }) => `promoted check ${id} not recorded: ${text} (add "CHECKED: ${id} <how you checked>" to FEATURE-<T>.md)`);
  return [...base, ...extra];
}

export function promotedChecks(root, stage) {
  const text = read(path.join(root, 'orchestrator', 'checks.md')) ?? '';
  return [...text.matchAll(/^- (c\d+) \[(\w+)\] (.+?)\s*$/gm)]
    .filter((m) => m[2] === stage)
    .map((m) => ({ id: m[1], text: m[3].replace(/\s*\(category: [^)]*\)$/, '') }));
}
