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
  assert.ok(has(checkGate(r, T), /FEATURE-<T>\.md does not exist/));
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
