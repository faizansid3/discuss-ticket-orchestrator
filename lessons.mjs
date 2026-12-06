import fs from 'node:fs';
import path from 'node:path';
import { STAGES } from './state.mjs';

// Pure parsing and counting for the lessons brain. lessons-cli.mjs is the only caller that
// touches gh; everything here takes plain data so it can be tested with fixtures.

const SEV = [
  ['high', /\[(high|critical)\]/i],
  ['medium', /\[medium\]|should fix|must fix/i],
  ['low', /\[low\]|\bminor\b|\bnit\b/i],
];
export const parseSeverity = (text) => (SEV.find(([, re]) => re.test(text)) ?? ['unknown'])[0];

// A heading line such as "**Should fix**" sets the default severity for the numbered points under it.
const HEADING = /^\W*(should fix|must fix|minor|nit|high|medium|low)\W*$/i;
export function splitPoints(body) {
  const pts = [];
  let section = 'unknown';
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    const h = line.match(HEADING);
    if (h) { section = parseSeverity(`[${h[1]}]`); continue; }
    const m = line.match(/^\d+\.\s+(.*)$/);
    if (m) {
      const own = parseSeverity(m[1]);
      pts.push({ text: m[1], severity: own === 'unknown' ? section : own });
    } else if (line && pts.length) {
      pts[pts.length - 1].text += ` ${line}`; // continuation of the previous point
    }
  }
  return pts.length ? pts : [{ text: body.trim(), severity: parseSeverity(body) }];
}

const BOT = /\[bot\]$|^(sonarqubecloud|copilot)/i;
export function buildRows({ pr, title, prAuthor, inline = [], reviews = [], issue = [], failedChecks = [], date }) {
  const ticket = title.match(/QUAL-\d+/)?.[0] ?? null;
  const ok = (c) => c.user?.login && !BOT.test(c.user.login) && c.user.login !== prAuthor && c.body?.trim();
  const base = (x) => ({ pr, ticket, file: null, line: null, category: null, stage: null, date, ...x });
  const rows = [];
  for (const c of inline.filter(ok)) {
    rows.push(base({ id: `c${c.id}`, source: 'review-inline', reviewer: c.user.login, severity: parseSeverity(c.body), file: c.path ?? null, line: c.line ?? c.original_line ?? null, text: c.body.trim() }));
  }
  for (const r of reviews.filter(ok)) {
    const numbered = /^\s*\d+\.\s+/m.test(r.body);
    if (r.state === 'APPROVED' && !numbered) continue; // a plain approval teaches nothing
    splitPoints(r.body).forEach((p, i) => rows.push(base({ id: `r${r.id}-${i + 1}`, source: 'review-body', reviewer: r.user.login, severity: p.severity, text: p.text })));
  }
  for (const c of issue.filter(ok)) {
    rows.push(base({ id: `i${c.id}`, source: 'review-pr', reviewer: c.user.login, severity: parseSeverity(c.body), text: c.body.trim() }));
  }
  // Sonar is ignored by decision (its analysis fails on every PR), so its checks are never lessons.
  for (const k of failedChecks.filter((k) => !/sonar/i.test(k.name))) {
    rows.push(base({ id: `k${pr}-${k.name}`, source: 'ci', reviewer: 'ci', severity: 'unknown', text: `check failed: ${k.name}` }));
  }
  return rows;
}

// Malformed lines are reported by line number and kept as they are, never dropped or rewritten.
export function readRows(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { /* no file yet */ }
  const rows = [];
  const bad = [];
  text.split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    try { rows.push(JSON.parse(l)); } catch { bad.push(i + 1); }
  });
  return { rows, bad };
}

export function appendRows(file, rows) {
  const seen = new Set(readRows(file).rows.map((r) => r.id));
  const fresh = rows.filter((r) => !seen.has(r.id) && seen.add(r.id));
  if (!fresh.length) return 0;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let prefix = '';
  try { const t = fs.readFileSync(file, 'utf8'); if (t && !t.endsWith('\n')) prefix = '\n'; } catch { /* new file */ }
  fs.appendFileSync(file, prefix + fresh.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return fresh.length;
}

export function setTag(file, id, category, stage) {
  if (!STAGES.includes(stage)) throw new Error(`stage must be one of: ${STAGES.join(', ')}`);
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  let hit = false;
  const out = lines.map((l) => {
    try {
      const r = JSON.parse(l);
      if (r.id !== id) return l;
      hit = true;
      return JSON.stringify({ ...r, category, stage });
    } catch { return l; } // keep malformed or blank lines verbatim
  });
  if (!hit) throw new Error(`unknown id: ${id}`);
  fs.writeFileSync(file, out.join('\n'));
}

// A category counts per distinct TICKET (three comments on one PR are one lesson, not a pattern),
// and only tagged rows count. Already-promoted categories are not flagged again.
export function report(rows, checksText = '') {
  const by = new Map();
  for (const r of rows) {
    if (!r.category) continue;
    const e = by.get(r.category) ?? { category: r.category, tickets: new Set(), count: 0 };
    e.count += 1;
    if (r.ticket) e.tickets.add(r.ticket);
    by.set(r.category, e);
  }
  const categories = [...by.values()].map((e) => ({
    category: e.category, tickets: [...e.tickets], count: e.count,
    promoted: checksText.includes(`(category: ${e.category})`),
  }));
  return { categories, flagged: categories.filter((c) => c.tickets.length >= 3 && !c.promoted).map((c) => c.category) };
}
