# 06: Demo-mode page: open Orders, timeline, Source viewer, Collected tick

**What to build:** A visitor opens one Next.js page running in Demo mode on the in-memory repository seeded from synthetic fixtures. They see every open Order at a glance, can open its Event timeline and the Source behind each fact, and can tick an Order as Collected. The existing static prototype is the design reference.

**Blocked by:** 02 (Parcels and Events)

**Status:** ready-for-human (implemented, awaiting review)

- [x] Summary stats at the top (e.g. counts of open, Ready for pickup, Exception)
- [x] Each open Order shows merchant name, Item names, status and deadline (Ready for pickup deadline where present)
- [x] An Order's Parcels and their Events show as an ordered timeline
- [x] Every Order and Event links to its Source; in Demo mode this opens an in-app viewer of the synthetic email
- [x] Ticking Collected sets the Order to Collected; Collected is set only by the person and never by email
- [x] All data on the page comes through the core's public interface and repository, not from parsing fixtures in the UI

## Comments

Implemented on branch `ticket/06-demo-mode-page`, 2026-12-02.

- Core gains `orders()`, `setCollected(orderNumber, collected)` and `source(messageId)`. Collected is a person's mark stored apart from email facts (ADR 0001); a Collected Order is closed and its summary status is "Collected". `source` only returns an email a stored fact came from.
- Demo mode (`lib/demo-core.ts`) seeds an in-memory repository by ingesting the test fixture mailbox with recorded extractions; no live model call. One core per server process, so Collected ticks are shared by every visitor until restart. Ticket 11 needs to decide whether that is acceptable for the public demo.
- The tick shows on Orders with a Parcel Ready for pickup, and on Collected Orders so it can be undone. Layout, stat tiles and wording follow `docs/design/prototype.dc.html`: one Orders list, most pressing first, finished Orders last. The ask box and the Review queue from the prototype belong to tickets 07 and 09. The prototype has no Exception tile; an Exception shows as a red pill and counts under "On the way or waiting".
- Item names show in English. Each extracted Item now has `nameEnglish` next to `name` (as written, kept for Q&A matching and checking against the Source); brand, merchant and carrier names stay as written. Extraction recordings re-recorded; ingestion eval still 100% in every category (`evals/runs/2026-12-02T1357-claude-sonnet-5-5.json`). The Q&A tools still return `name` only, so the Q&A prompt is unchanged.
- Not changed: the Q&A tool descriptions still say "open: not yet fully Delivered". Changing them is a prompt change that needs an eval run; left for ticket 07.
- Repo switched to `moduleResolution: Bundler` with extensionless imports so Next.js can build the core (see build log).
