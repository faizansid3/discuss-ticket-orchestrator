#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freeGb } from './disk.mjs';

// Housekeeping for finished sprints. `scan` only lists. `delete` runs only on names given on the
// command line AND with --confirm, and only after Faizan said yes in chat for that exact list.

export function ticketOfFolder(name) {
  const m = name.match(/qual-(\d+)/i) ?? name.match(/(?<!\d)(\d{4})(?!\d)/);
  return m ? `QUAL-${m[1]}` : null;
}

// A folder is deletable only when its ticket is Done in Jira (QA passed and released, decided by
// Faizan 2026-12-07), has a merged PR and no open PR, and the folder is not protected. Until Done the
// worktree and evidence stay, because QA may still send the ticket back. doneTickets comes from
// Claude reading Jira, so this script never needs Jira credentials.
export function candidates({ worktrees = [], specTickets = [], mergedTickets, openTickets, protectedNames, doneTickets = new Set() }) {
  const ok = (name, t) => t && doneTickets.has(t) && mergedTickets.has(t) && !openTickets.has(t) && !protectedNames.has(name);
  const out = [];
  for (const w of worktrees) {
    const t = ticketOfFolder(w);
    if (ok(w, t)) out.push({ kind: 'worktree', name: w, ticket: t, reason: 'Jira Done, PR merged, no open PR' });
  }
  for (const t of specTickets) {
    if (ok(t, t)) out.push({ kind: 'spec', name: t, ticket: t, reason: 'Jira Done, PR merged, no open PR (proof record: holds evidence.html)' });
  }
  return out;
}

// True when another top-level folder's node_modules is a link (symlink or junction) into `dir`.
// Deleting such a folder would break that other worktree (see the node_modules hosts note).
export function hostsJunction(root, dir) {
  let real;
  try { real = fs.realpathSync(dir).toLowerCase() + path.sep; } catch { return false; }
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return false; }
  for (const e of entries) {
    const nm = path.join(root, e.name, 'node_modules');
    try {
      if (fs.lstatSync(nm).isSymbolicLink() && fs.realpathSync(nm).toLowerCase().startsWith(real)) return true;
    } catch { /* not a link or not there */ }
  }
  return false;
}

function dirSize(d) {
  let n = 0;
  let es;
  try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return 0; }
  for (const e of es) {
    const p = path.join(d, e.name);
    if (e.isSymbolicLink()) continue; // never follow links when measuring
    if (e.isDirectory()) n += dirSize(p);
    else { try { n += fs.statSync(p).size; } catch { /* gone */ } }
  }
  return n;
}

// Remove node_modules LINKS inside a folder first, so removing the folder can never follow a
// junction into a protected host and delete the real node_modules there.
function dropLinks(dir) {
  const spots = [path.join(dir, 'node_modules')];
  try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) spots.push(path.join(dir, e.name, 'node_modules')); } catch { /* ignore */ }
  for (const s of spots) {
    try {
      if (!fs.lstatSync(s).isSymbolicLink()) continue;
      try { fs.rmdirSync(s); } catch { fs.unlinkSync(s); }
    } catch { /* absent */ }
  }
}

const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function removeWorktree(dir) {
  let main = null;
  let branch = null;
  try {
    const g = fs.readFileSync(path.join(dir, '.git'), 'utf8').match(/gitdir:\s*(.+)/)?.[1].trim();
    if (g) main = path.resolve(g, '..', '..', '..'); // <repo>/.git/worktrees/<name> up to <repo>
  } catch { /* not a linked worktree */ }
  if (main) {
    try { branch = git(['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD']).trim(); } catch { /* detached */ }
  }
  dropLinks(dir);
  if (main) { try { git(['-C', main, 'worktree', 'remove', '--force', dir]); } catch { /* fall back below */ } }
  fs.rmSync(dir, { recursive: true, force: true });
  const notes = [];
  if (main) {
    try { git(['-C', main, 'worktree', 'prune']); } catch { /* ignore */ }
    if (branch && !['HEAD', 'main', 'master', 'develop'].includes(branch)) {
      try { git(['-C', main, 'branch', '-d', branch]); notes.push(`branch ${branch} deleted`); }
      catch (e) { notes.push(`branch ${branch} kept (git refused: ${String(e.stderr).trim().split('\n')[0]})`); }
    }
  }
  return notes;
}

const fmt = (b) => (b > 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${(b / 1024 ** 2).toFixed(0)} MB`);
const split = (s) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);

// PRs live in several repos, so ask every repo that has a checkout at depth 1 (plus worktrees).
function repoList(root) {
  const repos = new Set();
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const d = path.join(root, e.name);
    if (!fs.existsSync(path.join(d, '.git'))) continue;
    try {
      const url = git(['-C', d, 'remote', 'get-url', 'origin']).trim();
      repos.add(url.replace(/.*github\.com[:/]/, '').replace(/\.git$/, ''));
    } catch { /* no remote */ }
  }
  return [...repos];
}

function prTickets(root) {
  if (process.env.ORCH_MERGED !== undefined) return { merged: new Set(split(process.env.ORCH_MERGED)), open: new Set(split(process.env.ORCH_OPEN)), repos: ['(from env)'], failed: [] };
  const merged = new Set();
  const open = new Set();
  let ignored = [];
  try { ignored = fs.readFileSync(path.join(root, 'orchestrator', 'ignore-repos.txt'), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')); } catch { /* none */ }
  const repos = repoList(root).filter((r) => !ignored.includes(r));
  const failed = [];
  for (const repo of repos) {
    let list;
    try {
      list = JSON.parse(execFileSync('gh', ['pr', 'list', '--repo', repo, '--state', 'all', '--limit', '300', '--json', 'title,state'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch { failed.push(repo); continue; } // unreadable repo: reported, and it blocks delete (an open PR there would go unseen)
    for (const p of list) {
      const t = p.title.match(/QUAL-\d+/)?.[0];
      if (!t) continue;
      if (p.state === 'MERGED') merged.add(t);
      if (p.state === 'OPEN') open.add(t);
    }
  }
  return { merged, open, repos, failed };
}

function main() {
  const root = process.env.ORCH_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const [cmd, ...args] = process.argv.slice(2);
  let protectedNames = new Set();
  try { protectedNames = new Set(fs.readFileSync(path.join(root, 'orchestrator', 'protected.txt'), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))); } catch { /* none */ }
  const worktrees = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name.startsWith('wt-')).map((e) => e.name);
  let specTickets = [];
  try { specTickets = fs.readdirSync(path.join(root, 'specs'), { withFileTypes: true }).filter((e) => e.isDirectory() && /^[A-Z]+-\d+$/.test(e.name)).map((e) => e.name); } catch { /* none */ }
  const { merged, open, repos, failed } = prTickets(root);
  // Done list: `--done=QUAL-1,QUAL-2` (Claude fills it from Jira) or ORCH_DONE. Empty means nothing qualifies.
  const doneArg = args.find((a) => a.startsWith('--done='));
  const done = new Set(split(doneArg ? doneArg.slice('--done='.length) : process.env.ORCH_DONE));
  const cands = candidates({ worktrees, specTickets, mergedTickets: merged, openTickets: open, protectedNames, doneTickets: done });
  const dirOf = (c) => (c.kind === 'worktree' ? path.join(root, c.name) : path.join(root, 'specs', c.name));

  if (cmd === 'scan') {
    for (const d of ['C:/', 'E:/']) { try { console.log(`${d} ${freeGb(d).toFixed(1)} GB free`); } catch { /* not present */ } }
    console.log(`repos asked: ${repos.join(', ') || '(none found)'}`);
    if (failed.length) console.log(`WARNING: could not read PRs of: ${failed.join(', ')}. Their tickets may look deletable when they are not. delete is blocked until you list them in orchestrator/ignore-repos.txt (Faizan decides).`);
    if (!done.size) console.log('No Done list given: pass --done=QUAL-1,QUAL-2 (the tickets Jira shows as Done). Until then nothing qualifies.');
    const sizes = args.includes('--sizes');
    cands.forEach((c) => console.log(`${c.kind.padEnd(8)} ${c.name.padEnd(28)} ${c.ticket}  ${sizes ? fmt(dirSize(dirOf(c))) : ''}  ${c.reason}`));
    console.log(`${cands.length} candidate(s). Nothing was deleted. Protected: ${[...protectedNames].join(', ') || '(none)'}`);
    return 0;
  }
  if (cmd === 'delete') {
    const names = args.filter((a) => !a.startsWith('--'));
    const confirm = args.includes('--confirm');
    if (failed.length) { console.log(`REFUSED all: could not read PRs of ${failed.join(', ')}; an open PR there would go unseen`); return 1; }
    let refused = 0;
    for (const name of names) {
      const c = cands.find((x) => x.name === name);
      if (protectedNames.has(name)) { console.log(`REFUSED ${name}: protected`); refused++; continue; }
      if (!c) { console.log(`REFUSED ${name}: not a candidate (ticket not Done in Jira, not merged, still has an open PR, or unknown)`); refused++; continue; }
      if (c.kind === 'worktree' && hostsJunction(root, dirOf(c))) { console.log(`REFUSED ${name}: another folder's node_modules points into it`); refused++; continue; }
      if (!confirm) { console.log(`would delete ${c.kind} ${c.name} (${c.ticket}); run again with --confirm after Faizan's yes`); continue; }
      const notes = c.kind === 'worktree' ? removeWorktree(dirOf(c)) : (fs.rmSync(dirOf(c), { recursive: true, force: true }), []);
      console.log(`deleted ${c.kind} ${c.name}${notes.length ? ` (${notes.join('; ')})` : ''}`);
    }
    return refused ? 1 : 0;
  }
  console.error('usage: cleanup <scan [--sizes]|delete <name...> [--confirm]>');
  return 1;
}

// Run only as a script, not when a test imports the pure functions above.
if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  try { process.exit(main()); } catch (e) { console.error(e.message); process.exit(1); }
}
