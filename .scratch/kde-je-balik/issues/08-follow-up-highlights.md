# 08: Follow-up highlights

**What to build:** Orders that need attention stand out on the page, with no email or push. An Order is highlighted when its pickup deadline is 2 days away or less and it is not Collected, or when no Event has arrived 3 days after its estimated delivery. Both thresholds are tunable.

**Blocked by:** 06 (Demo-mode page)

**Status:** ready-for-agent

- [ ] The core flags non-terminal Orders by both rules, given a "now" so tests are deterministic
- [ ] Collected and terminal Orders are never flagged
- [ ] Thresholds (default 2 days and 3 days) are configurable
- [ ] Flagged Orders are visibly highlighted on the page with the reason (deadline soon / stuck)
- [ ] No notifications leave the app
- [ ] Deterministic tests cover both rules and the boundaries

## Comments
