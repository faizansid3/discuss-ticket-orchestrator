# Ledger: plan E:\DiscussDev\orchestrator\docs\plan.md (executed inline, no agents)

Pre-flight: Task 2 consumes dirFor/loadState from Task 1, Task 3 consumes Tasks 1+2, Task 4 consumes activeTicket/loadState: signatures match.

Ruling: no worktree, ledger in docs/ instead of .superpowers/ — E:\DiscussDev is not a git repo and all work is new files — cost if wrong: none.
Ruling: skipped loading the TDD skill; the plan's steps already encode RED then GREEN and I ran RED first — cost if wrong: none seen.
Ruling: test command uses a glob, `node --test "test/*.test.mjs"` — Node 24 treats a bare dir as a module — cost: plan text edited.
Ruling: gate test for build expects /FEATURE-<T>\.md does not exist/ — plan test said FEATURE-QUAL-1.md but plan impl message says <T>; impl wins — cost: none.

Task 1: complete (state.mjs, 5 tests)
Task 2: complete (gate.mjs, 8 tests)
Task 3: complete (orch.mjs, 2 tests)
Task 4: complete (card 261 words, inject.mjs, 4 tests, hook registered in .claude/settings.json) — live SessionStart/compact check still needs Faizan
Task 5: complete (command, LESSONS.md, PRACTICES pointer); full run: tap `# tests 19 / # pass 19 / # fail 0`; e2e walk of QUAL-9 through all 8 stages in a temp root OK, temp removed, specs/ACTIVE not created in the real root
Final review: self-review (no subagent: Faizan's no-agents rule)
Final: minor (deferred): specs/ACTIVE holds ONE ticket; parallel tickets (several wt-* worktrees) will overwrite it. Fix in stage 2 if needed.
Live check 2026-12-06: fresh session in E:\DiscussDev quoted the card's first line and "No active ticket" (SessionStart works, reported by Faizan).
Live check 2026-12-06: after /compact the card was quoted again (reported by Faizan). SessionStart fires after compact; no PostCompact hook needed. Stage 1 fully verified.

## Stage 2 (plan-stage2.md), executed inline 2026-12-07, no agents
Ruling: ticketOfFolder uses `qual-N` first, else a standalone 4-digit run — plan said 3-5 digits but also expected wt-skel-222 to be null; 4 digits satisfies both — cost: a 3-digit ticket without "qual-" in the folder name is not auto-detected (safe side).
Ruling: candidates() takes plain lists, not root — keeps it pure and testable — cost: none.
Ruling: scan skips unreadable repos with a WARNING and delete refuses ALL deletes while any repo is unreadable and not listed in ignore-repos.txt — an open PR in an unseen repo would otherwise look like "no open PR" — cost: delete stays blocked until Faizan decides about <owner>/<repo>.
Ruling: dropLinks() removes node_modules links before any folder removal and a test proves the junction target survives — the host-junction risk is real (memory note) — cost: none.
Ruling: ingest/gh not unit-tested (fixtures cover parsing); one real read-only run on PR 288 instead.
Task 1-5: complete. Task 6: complete (ticket.md steps 7-8, PRACTICES section 11, LESSONS.md note).
Full run: tap `# tests 44 / # pass 44 / # fail 0`; card 309 words.
Real checks: ingest PR 288 in a temp root added 15 rows, re-run added 0, temp removed; cleanup scan on the real root listed 15 candidates (10 worktrees, 5 spec folders), nothing deleted; C: 40.0 GB, E: 70.1 GB free.
Final review: self-review (no agents).
Final: minor (deferred): "merged" is judged from PR titles containing QUAL-n. A merged PR titled without the key, or a follow-up PR not yet opened for a merged ticket, can make a worktree look finished. That is why delete needs Faizan's yes on the list.
Final: minor (deferred): scan --sizes walks node_modules and can be slow; sizes not yet run on the real root.
Final: minor (deferred): the promotion step (checks.md) is manual by design; no test of the Claude-side flow.

## Cleanup rule change 2026-12-07 (Faizan)
Decision: a worktree/spec/branch is a cleanup candidate only when the ticket is **Done** in Jira (not In Test: In Test = QA testing, per PRACTICES table). Claude reads Done from Jira and passes `--done=` (or ORCH_DONE); no Jira credentials in the script.
Tests first: 3 new failing, then code; full run: tap `# tests 47 / # pass 47 / # fail 0`; card 309 words before the card edit.
Real check (Jira JQL): the five finished tickets were all Ready for QA, so zero candidates today. Nothing deleted. Memory saved: cleanup-only-when-done.

## Stage 3: live pipeline view 2026-12-07 (Faizan: "complete it, don't ask")
Spec+plan: docs/design-stage3.md. Tests first: test/ui.test.mjs failed with ERR_MODULE_NOT_FOUND, then ui/server.mjs + ui/index.html; full run: tap `# tests 54 / # pass 54 / # fail 0`.
Ruling: polled every 1 s instead of fs.watch (recursive watch unreliable on Windows) - costs up to 1 s lag, one tiny read per second only while a page is open.
Ruling: server is read-only and loopback-only; orch.mjs stays the only state writer, so the page cannot disagree with the gates.
Live proof: served a throwaway ticket on a temp root (port 4178), changed state.json spec -> prove, page moved without reload (screenshot). Real specs/ untouched; both servers stopped. A temp folder under the OS temp dir was left behind (rm was blocked by a safety check; harmless).
Final: minor (deferred): no multi-ticket ordering/filtering; ACTIVE holds one ticket so only one gets the highlight.

## Stage 3 redesign 2026-12-07 (Faizan: reference screenshot)
Tests first: events.test.mjs + 4 new ui tests failed (module missing / assets 404), then code; full run tap `# tests 62 / # pass 62 / # fail 0`. Card 341 words (limit 350).
Ruling: no ETA tile and no Runs/Agents/Workflows nav - nothing real backs them; "Waiting on you" replaces ETA (from state approvals).
Ruling: events.jsonl is additive and never read by gates, so a damaged log cannot block or unblock a stage.
Ruling: "now doing" is only what Claude posts with `orch note`; the page says so when there is none instead of inventing activity.
Live proof: throwaway ticket on a temp ORCH_ROOT driven by the real orch commands (start, note, blocked check, approve, pass, jira-done); screenshots at 800 and 1280 px show feed, blocked item, waiting row, timeline. Real specs/ untouched. Demo temp folder left in OS temp.
Final: minor (deferred): old tickets without events.jsonl show an empty feed and no start time until their next orch command.
