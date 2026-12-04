-- Kde je balík? · One more Remove reason: after_sales (ticket 17b)
--
-- An email about an Order that needs no tracking: support, a complaint or
-- claim (reklamace), a discount for a damaged item. Kept apart from
-- not_an_order, so the scorecard shows how often the agent is unsure about
-- after-sales mail.

alter table review_decisions drop constraint review_decisions_reason_check;
alter table review_decisions
  add constraint review_decisions_reason_check
    check (reason in ('not_an_order', 'after_sales', 'duplicate', 'not_interested', 'ignored_sender'));
