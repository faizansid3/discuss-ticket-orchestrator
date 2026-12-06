import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpRoot } from './_helpers.mjs';
import { diskWarning } from '../disk.mjs';

const GB = 1024 ** 3;
const fake = (map) => (p) => {
  if (map[p] === 'throw') throw new Error('nope');
  return { bavail: map[p] / 1, bsize: GB };
};

test('under the limit warns and names the path', () => {
  const w = diskWarning(['E:/'], 20, fake({ 'E:/': 8 }));
  assert.match(w, /LOW DISK: E:\/ 8\.0 GB free, run cleanup scan and ask Faizan/);
});
test('over the limit is quiet', () => assert.equal(diskWarning(['E:/'], 20, fake({ 'E:/': 100 })), null));
test('a throwing statfs is ignored', () => assert.equal(diskWarning(['E:/'], 20, fake({ 'E:/': 'throw' })), null));
test('lowest of several is reported', () => {
  const w = diskWarning(['C:/', 'E:/'], 20, fake({ 'C:/': 10, 'E:/': 5 }));
  assert.match(w, /E:\//);
});
test('inject prints the LOW DISK line when forced', () => {
  const hook = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../hooks/inject.mjs');
  const o = spawnSync('node', [hook], { env: { ...process.env, ORCH_ROOT: tmpRoot(), ORCH_MIN_GB: '9999999' }, encoding: 'utf8' });
  assert.equal(o.status, 0);
  assert.match(o.stdout, /LOW DISK/);
});
