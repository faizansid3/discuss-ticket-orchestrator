import fs from 'node:fs';

const GB = 1024 ** 3;
export const freeGb = (p, statfs = fs.statfsSync) => { const s = statfs(p); return (s.bavail * s.bsize) / GB; };

// Returns one warning line for the emptiest path under the limit, else null. A path that cannot be
// read (for example C:/ on a non-Windows box) is skipped, never an error: this runs inside a hook.
export function diskWarning(paths, minGb, statfs = fs.statfsSync) {
  let low = null;
  for (const p of paths) {
    try {
      const gb = freeGb(p, statfs);
      if (gb < minGb && (!low || gb < low.gb)) low = { p, gb };
    } catch { /* skip */ }
  }
  return low ? `LOW DISK: ${low.p} ${low.gb.toFixed(1)} GB free, run cleanup scan and ask Faizan` : null;
}
