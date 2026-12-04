-- Kde je balík? · Review queue decision "partial" (ticket 18)
--
-- For a cancelled or refunded Order: the cancellation or refund covers only
-- part of it (one item dropped, a discount), so the Order is tracked as usual.
-- One email cannot tell partial from full: it states an amount, not the order
-- total. The person can.

alter table review_decisions drop constraint review_decisions_action_check;
alter table review_decisions
  add constraint review_decisions_action_check
    check (action in ('track', 'partial', 'remove', 'attach'));
