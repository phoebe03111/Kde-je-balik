-- Kde je balík? · The person's own cancellation of an Order (ticket 20)
--
-- `collected` holds the person's one mark per Order. It was always "collected"
-- (they have it); it can now also be "cancelled" (they cancelled or withdrew
-- it, and no email said so). One row per Order, so the two exclude each other.

alter table collected
  add column kind text not null default 'collected' check (kind in ('collected', 'cancelled'));
