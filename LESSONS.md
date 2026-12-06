# Lessons (note only: since stage 2 the data lives in lessons.jsonl, managed by lessons-cli.mjs)

Format: `YYYY-MM-DD | TICKET | source (bug|review-high|review-med|review-low|ci|sonar) | category | what went wrong | stage that should have caught it`

2026-12-06 | orchestrator | bug | tooling | `node --test <dir>` fails on Node 24 (treats the dir as a module); plan said to use the dir | build (use a glob: `node --test "test/*.test.mjs"`)
