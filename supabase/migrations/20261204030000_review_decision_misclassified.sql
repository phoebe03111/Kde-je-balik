-- Kde je balík? · One more Remove reason: misclassified (ticket 19)
--
-- The agent set an email aside as not about an order, but it is (a shipping
-- notice, say), and the Order it is about is not tracked. Set by its own button
-- ("About an order not on the list"), not picked as a Remove reason; when the
-- Order is tracked, the person attaches the email to it instead. Either way the
-- scorecard counts the agent's miss.

alter table review_decisions drop constraint review_decisions_reason_check;
alter table review_decisions
  add constraint review_decisions_reason_check
    check (reason in ('misclassified', 'not_an_order', 'after_sales', 'duplicate', 'not_interested', 'ignored_sender'));
