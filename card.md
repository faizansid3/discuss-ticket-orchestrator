# Ticket loop card (re-injected every session start and after every compact)

Full manual: E:\DiscussDev\PRACTICES.md. If this card and PRACTICES.md differ, PRACTICES.md wins.

**Loop:** brainstorm -> spec -> build -> review -> prove -> pr -> merge. Only start tickets that are Ready.
Drive it with `node E:/DiscussDev/orchestrator/orch.mjs check <TICKET>`; a stage is not done until that passes.

**Stop in chat and show Faizan, with open questions, at:**
1. after brainstorm (plan), 2. after spec (ACs + test cases), 3. before opening the PR (evidence, tests, security),
4. before any Jira or GitHub comment (draft first), 5. before a merge (only on "merge it").
Run `orch approve` only after his yes in chat.

**Jira:** Claude moves statuses and says which move it made. `check` prints the move; do it, then `orch jira-done`.

**Hard rules**
- No agents or workflows unless Faizan asks. Be token-lean; quality is never traded for tokens.
- Never type, ask for, store or write down a password. Faizan signs in when the browser pane asks.
- Failing test first. i18n in all six locales and axe WCAG 2.2 AA tests on every change.
- Security pass on the diff when it touches auth, SQL, input, secrets, files or deletes.
- Prove every test case live in the browser with a screenshot; one evidence.html.
- Never merge unless told "merge it". Check the PR base branch first.
- Report faithfully: failing output is shown, skipped steps are named, nothing unverified is called working.

**Lessons:** after a review round run `node E:/DiscussDev/orchestrator/lessons-cli.mjs ingest <PR>`, tag the rows, run `report`; log fixed bugs with `add`. Promoted checks are in orchestrator/checks.md; the gate wants a `CHECKED: cN ...` line for each.

**Live view:** `node E:/DiscussDev/orchestrator/ui/server.mjs`, open http://127.0.0.1:4177. While working, post what you are doing: `node E:/DiscussDev/orchestrator/orch.mjs note <TICKET> "text"`.

**Disk:** on LOW DISK, or after QA sign-off, get the tickets Jira shows as **Done** (not Ready for QA, not In Test), run `node E:/DiscussDev/orchestrator/cleanup.mjs scan --done=QUAL-1,QUAL-2`, show Faizan the list with sizes, delete only on his yes for that exact list.
