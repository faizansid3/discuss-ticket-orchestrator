# Ticket orchestrator stage 2 (lessons brain + disk guard + cleanup): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native, inline, no agents). Steps use checkbox syntax.

**Goal:** Turn review comments and fixed bugs into counted lessons that become gate checks after 3 tickets, warn when disk is low, and clean up merged-sprint worktrees, branches and specs only after Faizan's yes.

**Architecture:** Same plain-Node, no-dependency style as stage 1. Pure functions do the parsing and counting and are tested with fixtures; thin CLIs call `gh` and the filesystem. `gate.mjs` gains one extra check source (`checks.md`); `hooks/inject.mjs` gains one disk line.

**Tech Stack:** Node built-ins, `gh` CLI, git.

**Spec:** `docs/design-stage2.md` (lessons) plus Faizan's 2026-12-06 additions (disk guard, cleanup), written in the "Cleanup" and "Disk guard" sections below.

## Plan form (ruling, declared up front)
To avoid paying for the code twice, this plan gives exact file paths, exported signatures, rules and the full test-case list per task. The code itself is written at execution time, test first. Faizan reviews the behaviour here; the ledger records any deviation.

## Global Constraints
- No npm dependencies. Test command (from `E:\DiscussDev\orchestrator`): `node --test "test/*.test.mjs"`.
- `card.md` stays at or under 350 words (currently 261).
- Hooks never block: new hook code is inside the existing try/catch and exits 0.
- **Nothing is ever deleted without Faizan's yes in chat for that exact list**, shown with sizes first. Delete is irreversible.
- Never touch the protected list (`orchestrator/protected.txt`): the worktrees listed in protected.txt (they hold the real `node_modules` that other worktrees' junctions point at).
- Sonar is ignored at ingest. No agents. Passwords stay Faizan's.

## Cleanup (new, from Faizan)
A sprint is "passed" when every PR for that ticket is merged and none is open. Then its `wt-*` worktree, its safe-deletable local branch and its `specs\<TICKET>` folder are candidates. `scan` only lists. `delete` runs only on named candidates with `--confirm`, and refuses: anything protected, anything whose ticket still has an open PR, and any folder that other `node_modules` junctions point into. Evidence (`specs\<T>\evidence.html`) is the proof record, so the scan labels spec folders "proof record" and the chat list says so.

## Disk guard (new, from Faizan)
`inject.mjs` adds one line when C: or E: has under 20 GB free: "LOW DISK: E: 8.2 GB free, run cleanup scan and ask Faizan". Today: C 40.0 GB free, E 70.1 GB free, so no warning yet.

## Review Focus
- Same comment fetched twice (re-ingest) must add no rows (Task 1).
- Review body with "**Should fix**" heading and numbered points: points inherit the heading's severity (Task 1).
- Three comments on ONE ticket must not trigger promotion; untagged rows never count (Task 1).
- Delete must refuse a protected folder, an open-PR ticket, and a folder hosting another worktree's `node_modules` junction (Task 5).
- A `CHECKED:` line for the wrong stage's check, or `c1` vs `c10`, must not satisfy the gate (Task 3).

## File structure
| File | Responsibility |
|---|---|
| `orchestrator/lessons.mjs` | pure parsing/counting + file helpers (exports below) |
| `orchestrator/lessons-cli.mjs` | CLI: `ingest`, `add`, `tag`, `report` (gh calls live here only) |
| `orchestrator/gate.mjs` (modify) | add promoted-check requirement |
| `orchestrator/checks.md` | promoted checklist, written only after approval |
| `orchestrator/disk.mjs` | `diskWarning(paths, minGb, statfs)` |
| `orchestrator/hooks/inject.mjs` (modify) | append disk line |
| `orchestrator/cleanup.mjs` | `scan` and `delete` |
| `orchestrator/protected.txt` | names never deleted |
| `card.md`, `.claude/commands/ticket.md`, `PRACTICES.md` (modify) | one-line pointers/rules |
| `orchestrator/test/*.test.mjs` | tests |

---

### Task 1: Lessons core (pure functions)

**Files:** Create `orchestrator/lessons.mjs`, `orchestrator/test/lessons.test.mjs`

**Interfaces (Produces):**
- `parseSeverity(text) -> 'high'|'medium'|'low'|'unknown'`: `[High]`/`[Critical]` high; `[Medium]`/"should fix" medium; `[Low]`/"minor"/"nit" low.
- `splitPoints(body) -> {text, severity}[]`: one entry per numbered point (`1.` `2.`); a heading line like `**Should fix**` or `**Minor**` sets the default severity for the points after it; no numbered points returns the whole body as one point.
- `buildRows({pr, title, prAuthor, inline, reviews, issue, failedChecks, date}) -> Row[]` with `Row = {id, pr, ticket, source, reviewer, severity, file, line, text, category:null, stage:null, date}`. Ids: inline `c<id>`, review point `r<id>-<n>`, PR comment `i<id>`, CI `k<pr>-<name>`. Skips: bot logins (`[bot]` suffix, sonarqubecloud, copilot), the PR author, empty bodies, `APPROVED` reviews with no numbered points, Sonar checks. `ticket` is the first `QUAL-\d+` in the title or null.
- `readRows(file) -> {rows, bad:number[]}` (bad = 1-based line numbers of malformed lines, kept, never rewritten), `appendRows(file, rows) -> number` (adds only unseen ids), `setTag(file, id, category, stage)` (stage must be in `STAGES`; throws on unknown id or stage; malformed lines preserved verbatim), `report(rows, checksText) -> {categories:[{category, tickets:string[], count, promoted}], flagged:string[]}`: only tagged rows count; `tickets` are distinct non-null; `flagged` = categories with 3 or more distinct tickets whose `(category: x)` is not already in `checksText`.

**Test cases (write first, watch fail, then implement):**
1. `parseSeverity`: each wording above plus unrelated text gives `unknown`.
2. `splitPoints`: `**Should fix**\n1. a\n2. b\n**Minor**\n3. c` gives medium, medium, low; a point carrying its own `[Low]` keeps `low`; body without numbers gives one point.
3. `buildRows`: bot, author, empty body, approval-with-no-points, Sonar check are all dropped; a real `[Low]` inline comment gives `severity low` with `file`/`line`; ticket extracted from `[QUAL-7001] title` and `QUAL-7002: title`; no ticket gives null.
4. `appendRows` twice with the same rows adds 0 the second time; a malformed line is reported in `bad` and survives `setTag`.
5. `setTag` unknown id or stage throws.
6. `report`: 3 comments on one ticket gives no flag; 3 tickets gives a flag; untagged rows ignored; a category already `(category: x)` in checks text is not flagged again.

---

### Task 2: Lessons CLI

**Files:** Create `orchestrator/lessons-cli.mjs`, `orchestrator/test/lessons-cli.test.mjs`

**Interfaces:** `node orchestrator/lessons-cli.mjs <ingest|add|tag|report> ...`; env `ORCH_ROOT` overrides the root; rows live in `<root>/orchestrator/lessons.jsonl`, checks in `<root>/orchestrator/checks.md`.
- `ingest <PR> [--repo owner/name]`: repo defaults to the git remote of the current directory. Uses `gh pr view --json title,author`, `gh api --paginate <url> --jq '.[]'` for inline comments, review comments and PR comments, and `gh pr checks --json name,state` (catch the non-zero exit gh returns for failing checks and still read stdout; failed = FAILURE or ERROR). On any gh failure print the reason, exit 1, write nothing. Prints `added N rows`.
- `add <TICKET> <bug|ci> <text...>`: manual row, id `m<timestamp>`.
- `tag <id> <category> <stage>`; `report` prints categories with counts, the flagged list, and any bad line numbers.

**Test cases:** tests do not call gh (fetching is isolated in one function that only `ingest` uses; `buildRows` is covered in Task 1). Spawn the CLI with `ORCH_ROOT`: `add` then `tag` then `report` shows the row; `tag` with a bad stage exits 1; `ingest` with gh unavailable is not tested (the PATH-stub idea in the spec is replaced by this split: same logic covered, no Windows `.cmd` stub). Manual check: run `ingest` read-only on a real PR number and look at the printed row count (Task 6).

---

### Task 3: Promoted checks in the gate

**Files:** Modify `orchestrator/gate.mjs`; Create `orchestrator/checks.md` (header only); Test `orchestrator/test/gate.test.mjs` (append)

**Interfaces:** `checks.md` lines look like `- c1 [build] text (category: case-sensitivity)`. New in `gate.mjs`: `promotedChecks(root, stage) -> {id, text}[]`. In `checkGate`, after the stage's own check, each promoted check for the current stage whose `CHECKED: <id>` is not a line start in `FEATURE-<T>.md` adds `promoted check <id> not recorded: <text> (add "CHECKED: <id> <how you checked>" to FEATURE-<T>.md)`. Match the id with a word boundary so `c1` never matches `c10`.

**Test cases:** stage with no checks is unchanged (all stage-1 tests still pass); a `[build]` check blocks the build gate until `CHECKED: c1 ...` exists; `CHECKED: c10` does not satisfy `c1`; a `[review]` check does not affect the `build` gate; a missing FEATURE file lists every promoted check.

---

### Task 4: Disk guard and card

**Files:** Create `orchestrator/disk.mjs`, `orchestrator/test/disk.test.mjs`; Modify `orchestrator/hooks/inject.mjs`, `orchestrator/card.md`

**Interfaces:** `diskWarning(paths:string[], minGb:number, statfs=fs.statfsSync) -> string|null`: for each path, free = `bavail * bsize`; returns `LOW DISK: <path> <x.x> GB free, run cleanup scan and ask Faizan` for the lowest one under the limit, else null; a throwing `statfs` returns null for that path. `inject.mjs` calls it for `C:/` and `E:/` with 20 and appends the line to the status when not null, inside the existing try/catch.
- Card gains (about 55 words, still at or under 350): promoted checks live in `orchestrator/checks.md` and the gate asks for `CHECKED:` lines; on LOW DISK or after a sprint ends run `node orchestrator/cleanup.mjs scan`, show the list with sizes in chat, delete only on Faizan's yes; never touch `protected.txt`.

**Test cases:** fake statfs 8 GB gives the warning naming that path; 100 GB gives null; throwing statfs gives null; two low paths report the lowest; the existing card word-limit test still passes; inject output contains the LOW DISK line when `ORCH_MIN_GB=9999` is set (env override read by inject for tests only).

---

### Task 5: Cleanup scan and delete

**Files:** Create `orchestrator/cleanup.mjs`, `orchestrator/protected.txt`, `orchestrator/test/cleanup.test.mjs`

**Interfaces:**
- Pure: `ticketOfFolder(name) -> 'QUAL-<digits>'|null` (first run of 3-5 digits, e.g. `wt-qual-1234-proof` gives `QUAL-1234`, `wt-skel-222` gives null), `candidates({root, mergedTickets:Set, openTickets:Set, protectedNames:Set, specTickets:string[]}) -> {kind:'worktree'|'spec', name, ticket, reason}[]`: a worktree/spec is a candidate only if its ticket is merged, not open, and its name is not protected; unknown-ticket folders are never candidates, `hostsJunction(root, dir) -> boolean`: true if any depth-1 folder under root has a `node_modules` symlink or junction whose realpath is inside `dir`.
- CLI (gh fetched here only): `scan [--sizes]` prints free space for C and E, then each candidate with kind, ticket and, with `--sizes`, its size (skipping symlinks), labelling spec folders "proof record"; `delete <name...> --confirm` recomputes candidates and, for each named one, refuses protected / not-a-candidate / hosts-a-junction (printing why, deleting nothing for that name); for a worktree it reads the branch, runs `git -C <main repo> worktree remove --force <dir>` (main repo from the `gitdir:` line in `<dir>\.git`), falls back to `fs.rmSync` plus `git worktree prune`, then `git branch -d <branch>` (safe delete only; report if git refuses); for a spec folder it removes `specs\<T>`. Without `--confirm` it only prints what it would do.

**Test cases:** `ticketOfFolder` for the five real folder names above; `candidates`: merged and not open gives a candidate, merged but open gives none, protected gives none, unknown-ticket gives none; `hostsJunction`: build a temp root with a folder whose `node_modules` is a symlink into another folder, expect true for that target and false for an unrelated one (skip this single case with a clear message if the OS refuses to create the symlink without privilege; junctions via `fs.symlinkSync(..., 'junction')` work without it); `delete` without `--confirm` removes nothing (temp dirs still exist); with `--confirm` on a protected name removes nothing and exits 1.

---

### Task 6: Wiring, docs, full run, real read-only checks

**Files:** Modify `.claude/commands/ticket.md`, `PRACTICES.md`, `orchestrator/docs/ledger.md`; add the stage-2 ledger section.

- [ ] Add to `ticket.md`: after review rounds run `lessons-cli ingest <PR>`, tag the new rows, run `report`; if something is flagged, show the draft check in chat and add it to `checks.md` only on Faizan's yes. After a sprint ends, run `cleanup scan` and show the list.
- [ ] `PRACTICES.md`: one short section "11. Learning and cleanup" pointing at the above; the old `LESSONS.md` is kept only as a note that `lessons.jsonl` is now the source of truth (add that line to it).
- [ ] Full test run, paste the real `# tests / # pass / # fail` summary.
- [ ] Real checks (read-only): `lessons-cli ingest 288 --repo <owner>/<repo>` in a temp `ORCH_ROOT` (look at the row count and a sample, then delete the temp); `cleanup scan` on the real root (list only). Show both outputs in chat. **No delete is run in this plan.** The real delete happens later, only after Faizan sees the scan list with sizes and says yes.
- [ ] Ledger: record rulings, results, deferred minors, "Final review: self-review (no agents)".
