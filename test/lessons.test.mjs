import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpRoot, put } from './_helpers.mjs';
import { parseSeverity, splitPoints, buildRows, readRows, appendRows, setTag, report } from '../lessons.mjs';

test('parseSeverity understands each wording', () => {
  assert.equal(parseSeverity('**[High]** x'), 'high');
  assert.equal(parseSeverity('[Critical] x'), 'high');
  assert.equal(parseSeverity('[Medium] x'), 'medium');
  assert.equal(parseSeverity('This Should fix before merge'), 'medium');
  assert.equal(parseSeverity('[Low] x'), 'low');
  assert.equal(parseSeverity('one minor thing'), 'low');
  assert.equal(parseSeverity('a nit'), 'low');
  assert.equal(parseSeverity('looks fine to me'), 'unknown');
});

test('splitPoints: headings set default severity, own label wins, no numbers = one point', () => {
  const pts = splitPoints('**Should fix**\n1. a\n2. b\n**Minor**\n3. c');
  assert.deepEqual(pts.map((p) => p.severity), ['medium', 'medium', 'low']);
  assert.deepEqual(pts.map((p) => p.text), ['a', 'b', 'c']);
  assert.equal(splitPoints('**Should fix**\n1. [Low] own label')[0].severity, 'low');
  assert.equal(splitPoints('just a remark').length, 1);
});

test('buildRows drops noise and keeps real review points', () => {
  const rows = buildRows({
    pr: 5, title: '[QUAL-7001] tooltip', prAuthor: 'faizan', date: '2026-12-07',
    inline: [
      { id: 1, user: { login: 'abhinav' }, body: '**[Low]** use first name', path: 'a.ts', line: 5 },
      { id: 2, user: { login: 'x[bot]' }, body: 'hi' },
      { id: 3, user: { login: 'faizan' }, body: 'done' },
      { id: 4, user: { login: 'abhinav' }, body: '   ' },
    ],
    reviews: [
      { id: 10, state: 'APPROVED', user: { login: 'adarsh' }, body: 'Approving, all good.' },
      { id: 11, state: 'COMMENTED', user: { login: 'adarsh' }, body: '**Should fix**\n1. a\n2. b\n**Minor**\n3. c' },
    ],
    issue: [{ id: 20, user: { login: 'sonarqubecloud' }, body: 'failed' }],
    failedChecks: [{ name: 'Sonar Quality' }, { name: 'lint' }],
  });
  assert.deepEqual(rows.map((r) => r.id), ['c1', 'r11-1', 'r11-2', 'r11-3', 'k5-lint']);
  assert.equal(rows[0].severity, 'low');
  assert.equal(rows[0].file, 'a.ts');
  assert.equal(rows[0].line, 5);
  assert.equal(rows[0].ticket, 'QUAL-7001');
  assert.equal(rows[0].category, null);
});

test('ticket is read from either title style, null when absent', () => {
  const t = (title) => buildRows({ pr: 1, title, prAuthor: 'f', date: 'd', inline: [{ id: 1, user: { login: 'a' }, body: 'x' }] })[0].ticket;
  assert.equal(t('QUAL-7002: demotion copy'), 'QUAL-7002');
  assert.equal(t('chore: bump wiki'), null);
});

test('appendRows is idempotent and malformed lines survive setTag', () => {
  const r = tmpRoot();
  const f = path.join(r, 'l.jsonl');
  const row = { id: 'c1', ticket: 'QUAL-1', category: null, stage: null, text: 'x' };
  assert.equal(appendRows(f, [row]), 1);
  assert.equal(appendRows(f, [row]), 0);
  fs.appendFileSync(f, '{broken\n');
  assert.deepEqual(readRows(f).bad, [2]);
  setTag(f, 'c1', 'case-sensitivity', 'build');
  const text = fs.readFileSync(f, 'utf8');
  assert.match(text, /"category":"case-sensitivity"/);
  assert.match(text, /\{broken/);
});

test('setTag rejects unknown id or stage', () => {
  const r = tmpRoot();
  const f = path.join(r, 'l.jsonl');
  appendRows(f, [{ id: 'c1', ticket: 'QUAL-1', category: null, stage: null }]);
  assert.throws(() => setTag(f, 'zzz', 'x', 'build'), /unknown id/);
  assert.throws(() => setTag(f, 'c1', 'x', 'nonsense'), /stage/);
});

test('report flags only at 3 distinct tickets, tagged rows only, not twice', () => {
  const mk = (id, ticket, category) => ({ id, ticket, category });
  const one = [mk('1', 'QUAL-1', 'a'), mk('2', 'QUAL-1', 'a'), mk('3', 'QUAL-1', 'a')];
  assert.deepEqual(report(one, '').flagged, []);
  const three = [mk('1', 'QUAL-1', 'a'), mk('2', 'QUAL-2', 'a'), mk('3', 'QUAL-3', 'a'), mk('4', 'QUAL-4', null)];
  const rep = report(three, '');
  assert.deepEqual(rep.flagged, ['a']);
  assert.equal(rep.categories[0].tickets.length, 3);
  assert.deepEqual(report(three, '- c1 [build] t (category: a)').flagged, []);
});
