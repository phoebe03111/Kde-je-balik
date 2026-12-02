# Eval history

One row per eval run that matters (baseline, and after any change that moves a score). Scores are per category.

| Date | Commit | Model | Change | Category | Score | Notes |
| ---- | ------ | ----- | ------ | -------- | ----- | ----- |
| 2026-12-02 | ticket 04 | claude-opus-5-5 | Baseline: first live run, 47-email corpus | All 11 categories | 100% | No failed checks. 134k input / 8.8k output tokens, about $0.71. Run file: `runs/2026-12-02T1241-claude-opus-5-5.json` |
| 2026-12-02 | ticket 04 | claude-sonnet-5-5 | Same corpus and prompt, Sonnet instead of Opus | All 11 categories | 100% | No failed checks. 134k input / 7.5k output tokens, about $0.34. Run file: `runs/2026-12-02T1242-claude-sonnet-5-5.json` |
| 2026-12-02 | ticket 04 | claude-sonnet-5-5 | Corpus grows to 63 emails (16 harder cases); Sonnet becomes the default extraction model | Handoff linking | 98% (40/41) | Only failure: one Handoff email names two Parcels and the extraction holds one tracking number (known design gap, SK-77031). All other 10 categories 100%. About $0.47. `runs/2026-12-02T1246-claude-sonnet-5-5.json` |
| 2026-12-02 | ticket 04 | claude-opus-5-5 | Same 63-email corpus, for comparison | Handoff linking | 98% (40/41) | Same single failure as Sonnet; all other categories 100%. About $0.95. `runs/2026-12-02T1246-claude-opus-5-5.json` |
