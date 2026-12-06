# Ticket orchestrator: design (stage 2: lessons brain)

Date: 2026-12-06. Status: DRAFT, waiting for Faizan's review. Builds on `design.md` (stage 1, done).

## Goal
Learn from what reviewers and CI tell us, so a mistake that keeps recurring becomes a gate check and stops
reaching review. One-off mistakes stay as notes; only repeats change the process.

## Constraints (from Faizan)
- Token-lean: collection is a script (no model tokens). The model tags rows once, inside a review round Claude already does.
- No agents. No hard-coding one-off fixes: only recurring categories are promoted.
- Sonar is ignored (its analysis fails on every PR; decided 2026-12-06). Sonar checks are skipped at ingest.
- Bugs fixed also become lessons.
- Human stop: Faizan approves each promotion in chat before it changes a gate.

## What the data looks like (read from PRs 288, 291, 292)
- Inline review comments, review bodies and PR (issue) comments are three separate GitHub endpoints.
- The main reviewer marks severity in inline comments as `[Low]` (also `[Medium]`, `[High]`). Another reviewer's review bodies use
  "Should fix" / "minor" in numbered lists. Bots (sonarqubecloud, copilot) and Faizan's own replies are noise.

## Components
| Unit | What it does | Depends on |
|---|---|---|
| `lessons.mjs ingest <PR> [--repo owner/name]` | Calls `gh`, parses comments into rows, appends new rows to `lessons.jsonl`. Idempotent by GitHub comment id. | gh, state.mjs key rules |
| `lessons.mjs add --source bug ...` | Adds a row by hand (bug fixed, CI failure) in the same format. | none |
| `lessons.mjs tag <id> <category> <stage>` | Sets category and the stage that should have caught it (Claude runs this after reading the rows). | lessons.jsonl |
| `lessons.mjs report` | Prints rows per category with distinct-ticket counts; lists categories at 3 or more tickets that are not yet promoted. | lessons.jsonl |
| `orchestrator/checks.md` | Promoted checklist: `- c1 [stage] text`. Written only after Faizan approves. | report |
| gate change in `gate.mjs` | At a stage, every promoted check for that stage needs a `CHECKED: cN <how it was checked>` line in FEATURE-<T>.md. | checks.md |
| card line | The card says: promoted checks are in `checks.md`; the gate lists them. | card.md |

## Row format (`lessons.jsonl`, one JSON object per line)
`{id, pr, ticket, source, reviewer, severity, file, line, text, category, stage, date}`
- `id`: `c<commentId>` for GitHub comments, `m<timestamp>` for manual rows.
- `source`: `review-inline | review-body | review-pr | ci | bug`.
- `severity`: `high | medium | low | unknown` from the text: `[High]`/critical to high; `[Medium]`/"should fix" to medium; `[Low]`/"minor"/"nit" to low; anything else unknown.
- Review bodies are split into one row per numbered point (`1.`, `2.` ...).
- `ticket`: first `QUAL-\d+` in the PR title; `null` if none.
- Skipped at ingest: bot authors, the PR author's own replies, empty bodies, approvals with no points, Sonar checks.
- `category` and `stage` start `null` until tagged.

## Promotion
`report` flags a category once it appears on 3 or more different tickets (distinct `ticket` values). Claude then
drafts a one-line checklist item and its stage, shows it in chat with the rows behind it, and waits. On Faizan's yes
it appends `- cN [stage] text` to `checks.md`. Untagged rows never count. Never auto-promote.

## Data flow
Review arrives, then `ingest <PR>` appends rows, then Claude tags them in the review round, then `report` after
each ingest; at 3 tickets Claude proposes a promotion, Faizan approves, `checks.md` grows, and the next ticket's gate
at that stage asks for `CHECKED: cN`.

## Error handling
- `gh` missing, not logged in, or rate limited: print the reason, exit 1, write nothing.
- Malformed JSON line in `lessons.jsonl`: skip it and say which line number; never rewrite the file.
- Unknown severity wording: row kept with `unknown`; never dropped.
- Repo defaults to the git remote of the current directory; `--repo` overrides.

## Testing
Node tests with a fake `gh` (a stub script on PATH returning canned JSON copied from PR 288's real shape):
severity parsing for each wording, review-body splitting, bot and self filtering, Sonar skip, idempotent re-ingest,
ticket extraction, `report` threshold (2 tickets: nothing, 3: flagged), tagged-only counting, and the gate
requiring `CHECKED:` lines (missing line blocks, present line passes, stage with no checks unchanged).

## Out of scope
- Live UI (stage 3).
- Reading Sonar or Copilot content.
- Auto-classifying categories with a model script (Claude tags inline, in a round it already does).
- Multi-ticket `ACTIVE` (deferred minor from stage 1).

## Decisions
- JSONL as the single source of truth: append-only, one row per line, easy to test and never needs a parser library. `LESSONS.md` stays the human-readable format note.
- Threshold of 3 distinct tickets, not 3 comments: one PR with three similar comments is one lesson, not a pattern.
- Gate asks for a `CHECKED:` line, not a pass/fail it cannot judge: it can only verify that the check was recorded, same honest limit as stage 1.
