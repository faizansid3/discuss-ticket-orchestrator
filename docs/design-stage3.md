# Stage 3: live pipeline view (spec + plan)

Goal: see which stage each ticket is in, live, at zero model tokens. Read-only; it never changes state.

## Design
- `ui/server.mjs`: zero-dependency Node http server. Binds 127.0.0.1 only (state holds ticket keys and Jira moves).
  - `snapshot(root)` reads `specs/*/state.json` (folders named like QUAL-123 only) and `specs/ACTIVE`.
    Returns `{ active, tickets: [{ ticket, stage, stageIndex, approvals, pendingJira, hasEvidence, updated, corrupt }] }`.
  - `GET /` page, `GET /api/state` JSON, `GET /events` SSE (snapshot on connect, then only when it changed; polled every 1 s,
    chosen over fs.watch because recursive watch is flaky on Windows). Any non-GET is 405, other paths 404.
- Page (`ui/index.html`, inline CSS/JS): 8-node pipeline per ticket. Done nodes filled, current node pulses, human-stop
  stages (brainstorm, spec, pr, merge) carry a hand marker, a banner shows the pending Jira move. All text set with
  textContent (no innerHTML). `prefers-reduced-motion` turns the pulse off. Status is also text, never colour alone (WCAG).
- Run: `node E:/DiscussDev/orchestrator/ui/server.mjs [--port=4177]`.

## Test cases
1. no specs folder -> `{active:null,tickets:[]}`
2. one ticket -> stage, stageIndex, approvals, pendingJira, hasEvidence true when evidence.html exists
3. corrupt state.json -> ticket listed with `corrupt:true`, no crash
4. folders not named like a ticket are ignored
5. `GET /api/state` returns the snapshot as JSON; POST is 405; unknown path 404
6. `/events` first message carries the snapshot; changing state.json pushes a second message; no change pushes nothing
7. server listens on 127.0.0.1 (address check)
8. page HTML never uses innerHTML (static check)

## Redesign 2026-12-07 (Faizan: reference screenshot, "bad UI")
Real data only. New backend piece: `events.mjs` appends `specs/<T>/events.jsonl` (start, stage, issue, approval, activity, jira) from orch.mjs;
new `orch note <T> "text"` is how Claude states what it is doing. Gates never read the log. `summarize()` derives start, per-stage
times, newest note and outstanding blocked items. Server adds `events`, `summary`, `waitingOnYou`, serves `app.css`/`app.js` (whitelist).
UI: sidebar of tickets, overview + progress, lifecycle timeline with glow on the active stage, current execution (done notes / now /
outstanding / waiting / next), live feed, 4 stat tiles; skeleton, empty, offline banner, auto-reconnect, responsive, reduced motion.
Deliberately not built: ETA (no honest source) and fake nav items (Runs, Agents, Workflows).
Extra test cases: events append/skip bad line; orch logs each command; note refuses empty; summarize cases; static whitelist; no HTML injection.
