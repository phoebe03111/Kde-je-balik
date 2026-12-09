-- Kde je balík? · The "Check for new mail" button (ticket 28). Personal mode only.
--
-- Checks now start from a button on the page instead of the daily launchd job.
-- Rows from the job keep the trigger 'scheduled'.

alter table mailbox_checks drop constraint mailbox_checks_trigger_check;
alter table mailbox_checks add constraint mailbox_checks_trigger_check
  check (trigger in ('scheduled', 'manual', 'button'));
