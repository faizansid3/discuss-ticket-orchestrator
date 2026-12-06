import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const tmpRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'orch-'));
export const put = (root, rel, text) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
