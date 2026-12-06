# Ticket orchestrator: design (stage 1: enforcement)

Date: 2026-12-06. Status: DRAFT, waiting for Faizan's review.

## Goal
Say `/ticket QUAL-123` and the same proven path runs every time, so the PR reaches review
with no high or medium findings and CI and Sonar pass. Rules must survive a compact.

## Constraints (from Faizan)
- $20 plan: the ticket is the main thing, the tooling is an add-on. Hooks, scripts and the UI cost no model tokens.
- Quality stays at 100%. No agents or Workflow runs by default (token cost).
- Claude moves Jira statuses and says which move it made.
- Claude never types, stores or writes down a password. Faizan signs in once per stack restart; the pane keeps the session.
- Bugs, review comments, CI and Sonar failures become lessons.
- Human stops happen in the chat (see "Human stops").

## Root cause being fixed
Rules live only in Claude's memory. After a compact, `CLAUDE.md` is reloaded but it only points at
`PRACTICES.md`, and reading it is optional. The existing hooks (Obsidian only) enforce nothing.

## Components
| Unit | What it does | Depends on |
|---|---|---|
| `orchestrator/card.md` | About 300 words: current rules and hard constraints. Never grows past 350 words. | nothing |
| `orchestrator/hooks/inject.mjs` | SessionStart and PostCompact hook. Prints the card plus the active ticket's stage and next step. | card.md, state.json |
| `orchestrator/gate.mjs <TICKET> <stage>` | Checks the artifacts for leaving a stage. Exit 0 = pass. Exit 1 prints exactly what is missing. | spec files |
| `specs/<TICKET>/state.json` | Current stage, approvals received, artifacts done, where it stopped. | gate.mjs writes it |
| `/ticket <KEY>` command | Creates the state file, reads the Jira ticket, starts the Brainstorm stage. | all above |
| `LESSONS.md` | One line per failure: what, which stage should have caught it, ticket, date. (Used fully in stage 2.) | nothing |

## Stages and gates
| Stage | Gate to leave it | Jira move |
|---|---|---|
| Brainstorm | Plan and open questions shown in chat, Faizan approved | Ready to In Development |
| Spec | spec.md has at least one TC per AC, Faizan approved | none |
| Build | Failing test seen first, then passing; i18n (six locales) and a11y tests exist and pass | none |
| Review | Review notes recorded in FEATURE-<TICKET>.md | none |
| Prove | evidence.html has a screenshot per TC; backend TCs have a transcript | none |
| PR | Security section and Implementation plan in the PR body, Faizan approved | In Review |
| After merge | Faizan said "merge it" | Ready for QA |

A gate failing blocks the move and names the gap. It never auto-fixes.

## Human stops (shown in chat with open questions)
1. After Brainstorm: plan and open questions.
2. After Spec: ACs and test cases.
3. Before opening the PR: evidence, tests, security summary.
4. Before any Jira or GitHub comment: a draft first.
5. Before a merge: only on "merge it".
Not a stop: browser sign-in (Faizan signs in when the pane asks; Claude does not enter it).

## Data flow
`/ticket` creates state.json, then Claude works a stage, then runs `gate.mjs`, which on pass advances state.json and triggers the Jira move.
On every session start or compact, `inject.mjs` reads state.json and prints the card and "you are at stage X, next is Y".

## Error handling
- Missing or corrupt state.json: the hook says so and Claude rebuilds it from the spec folder; it never guesses the stage.
- Jira unreachable: the gate still passes, and the pending move is recorded in state.json and reported in chat.
- Hook script crash: it prints nothing and exits 0, so a broken hook never blocks a session.

## Testing
- Node test files for gate.mjs (pass and fail case per stage) and inject.mjs (no ticket, active ticket, corrupt state).
- A manual check: compact a session and confirm the card reappears.

## Out of scope (later stages)
- Stage 2: promote recurring LESSONS.md entries into extra gate checks; read review and CI results from GitHub.
- Stage 3: live UI, built 2026-12-07: see docs/design-stage3.md. Run `node E:/DiscussDev/orchestrator/ui/server.mjs`, open http://127.0.0.1:4177.
- Web research of other teams' flows (costly; only if Faizan asks).

## Decisions
- Node `.mjs` with no dependencies: Node is already on the machine and nothing needs installing.
- Hooks and gates over a longer CLAUDE.md: a hook can't be forgotten, and a gate can't be skipped.
- Single source of truth: card.md is a distillation of PRACTICES.md; if they differ, PRACTICES.md wins and the card is fixed.
