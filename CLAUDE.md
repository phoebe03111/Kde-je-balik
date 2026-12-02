# Kde je balík?

A parcel-tracking agent: it reads a person's email, follows every confirmed order of physical goods, and answers questions about where each parcel is. Domain terms are in `CONTEXT.md`.

## Agent skills

### Issue tracker

Issues and specs are local markdown files under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Build log

This project is a portfolio piece and its process is part of the deliverable.

- After fixing any non-obvious bug, or when an eval score changes, append an entry to `docs/build-log.md` using the template at the top of that file.
- After every eval run that is a baseline or moves a score, append rows to `evals/history.md`.
- Never put real email content, personal data or keys in either file.
