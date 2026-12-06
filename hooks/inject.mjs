import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { activeTicket, loadState } from '../state.mjs';
import { diskWarning } from '../disk.mjs';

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
  // ORCH_MIN_GB exists so tests can force the warning; real use keeps the 20 GB default.
  const disk = diskWarning(['C:/', 'E:/'], Number(process.env.ORCH_MIN_GB ?? 20));
  process.stdout.write(`${card}\n\n${status}\n${disk ? `${disk}\n` : ''}`);
} catch {
  // stay silent
}
process.exit(0);
