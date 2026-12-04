-- Kde je balík? · One more Remove reason: not_mine (ticket 17c)
--
-- The email really is about an order or a parcel, so the agent was not wrong
-- to queue it, but it is someone else's: forwarded by a family member, a gift,
-- a parcel picked up for someone. Kept apart from not_an_order (the agent was
-- wrong) and not_interested (says nothing about the agent).

alter table review_decisions drop constraint review_decisions_reason_check;
alter table review_decisions
  add constraint review_decisions_reason_check
    check (reason in ('misclassified', 'not_an_order', 'not_mine', 'after_sales', 'duplicate', 'not_interested', 'ignored_sender'));
