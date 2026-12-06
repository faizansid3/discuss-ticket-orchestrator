# Ticket Loop Orchestrator

A small, dependency-free toolkit that makes an AI coding agent follow the **same proven path from Jira ticket to merged PR, every time**, and that keeps working after the agent's context is compacted.

It is plain Node ES modules (Node 24, no `npm install`), about 1,000 lines, with 62 tests.

## Why this exists

Rules written in a prompt, a memory file or a long `PRACTICES.md` are advisory. After a context compaction the agent forgets them, and quality drifts. This project moves the rules out of the model's memory and into things that cannot be forgotten:

| Problem | Mechanism | Where |
|---|---|---|
| Rules vanish after `/compact` | A **SessionStart hook** re-injects a short rules card at every session start and after every compact | `hooks/inject.mjs`, `card.md` |
| Agent skips steps | **Gates**: a stage cannot advance until its artifacts exist (spec with test cases, failing then passing tests, evidence page, PR body) | `gate.mjs`, `orch.mjs` |
| Agent loses its place | A per-ticket **state machine** on disk | `state.mjs`, `specs/<T>/state.json` |
| Same review comment on every PR | A **lessons brain** that ingests review comments, tags them, and promotes mistakes seen on 3+ tickets to a required check | `lessons.mjs`, `lessons-cli.mjs`, `checks.md` |
| Disk fills with old worktrees | A guarded **cleanup** that only offers tickets that are Done in Jira | `cleanup.mjs`, `disk.mjs` |
| No visibility into what the agent is doing | A read-only **live pipeline view** | `ui/` |

The gates verify that evidence was *recorded*, not that it is *true*. They are a tripwire against skipped steps, not a replacement for review.

## The loop

```mermaid
flowchart LR
  B[Brainstorm] --> S[Spec] --> BU[Build] --> R[Review] --> P[Prove] --> PR[PR] --> M[Merge] --> D((Done))
  B -. "human stop 1: plan" .-> B
  S -. "human stop 2: ACs + test cases" .-> S
  PR -. "human stop 3: evidence, tests, security" .-> PR
  M -. "human stop 5: only on 'merge it'" .-> M
```

Stages advance only through `orch check`, which runs the stage's gate:

| Stage | Gate requires | Jira move on leaving |
|---|---|---|
| brainstorm | human approved the plan | In Development |
| spec | `spec.md` with `## AC-n` headings, each with a `### TC-n.m (proves AC-n)` test case, and human approval | |
| build | `FEATURE-<T>.md` with `RED: ..FAIL..`, `GREEN: ..PASS..`, `I18N: ..PASS..`, `A11Y: ..PASS..` lines | |
| review | a non-empty `## Review` section | |
| prove | `evidence.html` with a card per test case, each containing a screenshot or transcript | |
| pr | `pr-body.md` with `## Security` and `## Implementation plan`, and human approval | In Review |
| merge | human said "merge it" | Ready for QA |

A fourth stop applies to any Jira or GitHub comment (draft first, post on approval). Promoted lessons add extra `CHECKED: cN ...` lines the gate will demand.

## How a gate decision is made

```mermaid
sequenceDiagram
  participant A as Agent
  participant O as orch.mjs
  participant G as gate.mjs
  participant FS as specs/T/ (state.json, events.jsonl)
  A->>O: orch check QUAL-1234
  O->>G: checkGate(root, ticket)
  G->>FS: read state + artifacts
  alt something missing
    G-->>O: list of problems
    O->>FS: log "issue" event with the items
    O-->>A: BLOCKED (spec): spec.md does not exist
  else all present
    G-->>O: []
    O->>FS: advance stage, log "stage" event
    O-->>A: PASSED spec -> build (+ JIRA move to make)
  end
```

## Example: one ticket, end to end

Commands and output below are real (`orch.mjs` against a throwaway ticket).

```text
> orch start QUAL-1234
ACTIVE QUAL-1234: stage brainstorm

> orch note QUAL-1234 "Reading the Jira ticket and linked designs"
noted

> orch check QUAL-1234
BLOCKED (brainstorm): Faizan has not approved the brainstorm plan (after his yes in chat run: orch approve <T> brainstorm)
```

The agent shows the plan and open questions in chat and **stops**. The human replies "yes".

```text
> orch approve QUAL-1234 brainstorm
approved brainstorm for QUAL-1234

> orch check QUAL-1234
PASSED brainstorm -> spec
JIRA: move QUAL-1234 to "In Development", then run: orch jira-done QUAL-1234

> orch jira-done QUAL-1234
pending Jira move cleared
```

The agent moves the Jira ticket itself and says which move it made. In the `spec` stage it writes `spec.md`, shows the acceptance criteria and test cases, waits for approval, and so on through `build` (failing test first), `review`, `prove` (a screenshot per test case in `evidence.html`), `pr`, and `merge`. At each human stop the loop is blocked until `orch approve` is run, and `orch approve` is only run after a clear yes in chat.

```mermaid
sequenceDiagram
  actor H as Human
  participant A as Agent
  participant O as orch
  participant J as Jira / GitHub
  H->>A: /ticket QUAL-1234
  A->>O: start
  A->>H: plan + open questions (STOP 1)
  H->>A: yes
  A->>O: approve brainstorm, check
  A->>J: move to In Development
  A->>H: spec: ACs + test cases (STOP 2)
  H->>A: approved
  A->>A: failing test, code, review, prove in browser
  A->>H: evidence, tests, security notes (STOP 3)
  H->>A: open the PR
  A->>J: PR opened, move to In Review
  Note over A,J: review comments become lessons
  H->>A: merge it (STOP 5)
  A->>J: merge, move to Ready for QA
```

## Lessons brain

After each review round:

```text
node lessons-cli.mjs ingest <PR> --repo <owner>/<name>   # pulls review comments, skips bots, the PR author, plain approvals and Sonar
node lessons-cli.mjs tag <id> <category> <stage>          # the agent tags new rows once
node lessons-cli.mjs report                                # flags any category seen on 3+ distinct tickets
node lessons-cli.mjs add QUAL-1234 bug "<text>"            # fixed bugs and CI failures become rows too
```

Severity is read from the reviewer's own markers: `[High]`/`[Critical]` high, `[Medium]` or "should fix"/"must fix" medium, `[Low]`/"minor"/"nit" low. A flagged category is only added to `checks.md` after a human says yes; from then on the gate for that stage requires a `CHECKED: cN ...` line. Rows live in `lessons.jsonl` (git-ignored: it contains reviewers' words).

## Cleanup

Old worktrees and spec folders are removed only when **all** of these hold: the ticket is **Done** in Jira (QA passed, not merely Ready for QA), its PR is merged, it has no open PR, and it is not in `protected.txt`.

```text
node cleanup.mjs scan --sizes --done=QUAL-1,QUAL-2     # lists candidates, deletes nothing
node cleanup.mjs delete <names> --confirm --done=...    # only after a human yes for that exact list
```

Safety details: the Done list is passed in (the script needs no Jira credentials); node_modules junctions are unlinked before a folder is removed so a shared `node_modules` is never followed and deleted; branches are deleted with `git branch -d` only (never force) and never `main`/`master`/`develop`; if any repo's PRs cannot be read, delete refuses everything. A `LOW DISK` line appears at session start under 20 GB free.

## Live pipeline view

```text
node ui/server.mjs [--port=4177]      # then open http://127.0.0.1:4177
```

Read-only, loopback only, zero model tokens. Shows each ticket's lifecycle with the active stage glowing, a "waiting on you" state at human stops, the items currently blocking a stage, the agent's own `orch note` progress notes, a timestamped activity feed, and stage durations. Everything comes from `specs/<T>/state.json` and `specs/<T>/events.jsonl`; nothing is mocked, and a stage shows as done only when the state file says so. It handles loading, empty, offline and reconnect states. There is deliberately no ETA, because nothing honest can predict one.

```mermaid
flowchart LR
  orch[orch.mjs] -->|writes| state[state.json]
  orch -->|appends| ev[events.jsonl]
  state --> srv[ui/server.mjs]
  ev --> srv
  srv -->|SSE /events| page[browser page]
```

## Commands

| Command | Purpose |
|---|---|
| `orch start <T>` | Start or resume a ticket (key like `QUAL-123`) |
| `orch check <T>` | Run the current stage's gate; advance if it passes |
| `orch approve <T> <brainstorm\|spec\|pr\|merge>` | Record a human yes (only after the yes) |
| `orch jira-done <T>` | Clear the pending Jira move after making it |
| `orch note <T> "text"` | Say in plain words what is happening now |

## Layout

```text
orch.mjs          CLI: start | check | approve | jira-done | note
state.mjs         stages, per-ticket state, active ticket
gate.mjs          per-stage gate checks + promoted checks
events.mjs        append-only event log and summary for the live view
lessons*.mjs      lessons ingest / tag / report
cleanup.mjs       guarded Done-only cleanup;  disk.mjs: low-disk warning
hooks/inject.mjs  SessionStart hook: prints card.md + status
card.md           the short rules card (kept under 350 words)
checks.md         promoted checks (human-approved)
ui/               live pipeline view (server.mjs, index.html, app.css, app.js)
docs/             designs, plans and a decision ledger
test/             node:test suites
```

## Setup

1. Clone next to your repos. The scripts resolve the workspace root as the parent folder; set `ORCH_ROOT` to override.
2. Register the hook in the workspace's `.claude/settings.json` (SessionStart, which also fires after compact): `node <path>/orchestrator/hooks/inject.mjs`.
3. Optionally copy `protected.example.txt` to `protected.txt` and `ignore-repos.example.txt` to `ignore-repos.txt`.
4. Adapt `card.md`, the stage names in `state.mjs` and the Jira statuses in `JIRA_ON_LEAVE` to your process.

## Tests

```text
node --test "test/*.test.mjs"
```

On Node 24 pass the glob, not a bare directory. Expected: 62 pass, 0 fail.

## Design decisions

The reasoning behind each choice (why polling instead of `fs.watch`, why Done instead of Ready for QA for cleanup, why gates verify presence rather than truth) is in [`docs/ledger.md`](docs/ledger.md) and the design docs under `docs/`.

## Safety rules baked into the card

No agents unless asked; the agent never types, asks for or stores a password; failing test first; security pass on risky diffs; every test case proven in a real browser; never merge unless told; report failures faithfully.
