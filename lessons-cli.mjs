#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildRows, readRows, appendRows, setTag, report } from './lessons.mjs';

const root = process.env.ORCH_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'orchestrator', 'lessons.jsonl');
const checksFile = path.join(root, 'orchestrator', 'checks.md');
const [cmd, ...rest] = process.argv.slice(2);
const fail = (m) => { console.error(m); process.exit(1); };

// All gh access lives here; a failure aborts the ingest before anything is written.
function gh(args) {
  try {
    return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    // `gh pr checks` exits non-zero when a check failed but still prints the JSON we want.
    if (args[0] === 'pr' && args[1] === 'checks' && e.stdout) return e.stdout;
    throw new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${String(e.stderr || e.message).trim()}`);
  }
}
const ndjson = (args) => gh(args).split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));

function defaultRepo() {
  const url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  return url.replace(/.*github\.com[:/]/, '').replace(/\.git$/, '');
}

try {
  if (cmd === 'ingest') {
    const pr = rest[0];
    if (!/^\d+$/.test(pr ?? '')) fail('usage: lessons ingest <PR number> [--repo owner/name]');
    const i = rest.indexOf('--repo');
    const repo = i >= 0 ? rest[i + 1] : defaultRepo();
    const meta = JSON.parse(gh(['pr', 'view', pr, '--repo', repo, '--json', 'title,author']));
    const pull = (kind, p) => ndjson(['api', '--paginate', `repos/${repo}/${kind}/${pr}/${p}`, '--jq', '.[]']);
    let checks = [];
    try { checks = JSON.parse(gh(['pr', 'checks', pr, '--repo', repo, '--json', 'name,state'])); } catch { /* no checks reported */ }
    const rows = buildRows({
      pr: Number(pr), title: meta.title, prAuthor: meta.author.login, date: new Date().toISOString().slice(0, 10),
      inline: pull('pulls', 'comments'), reviews: pull('pulls', 'reviews'), issue: pull('issues', 'comments'),
      failedChecks: checks.filter((c) => ['FAILURE', 'ERROR'].includes(c.state)),
    });
    console.log(`added ${appendRows(file, rows)} rows (${rows.length} found)`);
  } else if (cmd === 'add') {
    const [ticket, source, ...words] = rest;
    if (!/^[A-Z]+-\d+$/.test(ticket ?? '')) fail(`bad ticket key: expected like QUAL-123, got "${ticket}"`);
    if (!['bug', 'ci'].includes(source)) fail('source must be bug or ci');
    const id = `m${Date.now()}`;
    appendRows(file, [{ id, pr: null, ticket, source, reviewer: 'manual', severity: 'unknown', file: null, line: null, text: words.join(' '), category: null, stage: null, date: new Date().toISOString().slice(0, 10) }]);
    console.log(`added ${id}`);
  } else if (cmd === 'tag') {
    const [id, category, stage] = rest;
    setTag(file, id, category, stage);
    console.log(`tagged ${id}: ${category} / ${stage}`);
  } else if (cmd === 'report') {
    const { rows, bad } = readRows(file);
    let checks = '';
    try { checks = fs.readFileSync(checksFile, 'utf8'); } catch { /* none yet */ }
    const rep = report(rows, checks);
    rep.categories.forEach((c) => console.log(`${c.category}: ${c.tickets.length} ticket(s) [${c.tickets.join(', ')}], ${c.count} row(s)${c.promoted ? ' (promoted)' : ''}`));
    console.log(`untagged rows: ${rows.filter((r) => !r.category).length}`);
    console.log(rep.flagged.length ? `FLAGGED for promotion (3+ tickets): ${rep.flagged.join(', ')}` : 'nothing flagged');
    if (bad.length) console.log(`malformed lines (kept): ${bad.join(', ')}`);
  } else {
    fail('usage: lessons <ingest|add|tag|report> ...');
  }
} catch (e) {
  fail(e.message);
}
