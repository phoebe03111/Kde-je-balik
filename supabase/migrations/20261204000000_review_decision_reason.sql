-- Kde je balík? · Why a Review queue item was removed (ticket 17)
--
-- Optional, and only on a remove. A fixed list, so nothing personal can be
-- typed in. 'ignored_sender' marks items removed because the person ignored
-- their sender, as opposed to items the person removed one by one. Rows from
-- before this migration have no reason.

alter table review_decisions
  add column reason text
    check (reason in ('not_an_order', 'duplicate', 'not_interested', 'ignored_sender')),
  add check (reason is null or action = 'remove');
