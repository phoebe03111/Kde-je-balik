# 06: Demo-mode page: open Orders, timeline, Source viewer, Collected tick

**What to build:** A visitor opens one Next.js page running in Demo mode on the in-memory repository seeded from synthetic fixtures. They see every open Order at a glance, can open its Event timeline and the Source behind each fact, and can tick an Order as Collected. The existing static prototype is the design reference.

**Blocked by:** 02 (Parcels and Events)

**Status:** ready-for-agent

- [ ] Summary stats at the top (e.g. counts of open, Ready for pickup, Exception)
- [ ] Each open Order shows merchant name, Item names, status and deadline (Ready for pickup deadline where present)
- [ ] An Order's Parcels and their Events show as an ordered timeline
- [ ] Every Order and Event links to its Source; in Demo mode this opens an in-app viewer of the synthetic email
- [ ] Ticking Collected sets the Order to Collected; Collected is set only by the person and never by email
- [ ] All data on the page comes through the core's public interface and repository, not from parsing fixtures in the UI

## Comments
