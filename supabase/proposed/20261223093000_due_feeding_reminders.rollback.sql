-- PROPOSED ROLLBACK for 20261223093000_due_feeding_reminders.sql.
-- Order: redeploy the current check-feeding-reminders function first (the
-- proposed function also falls back on its own if these are missing), then run this.
-- Dropping the claims table discards only operational claim records; the
-- authoritative "already notified" marker stays in notification_settings.
begin;
drop function if exists public.complete_feeding_reminder(uuid, uuid, uuid, boolean);
drop function if exists public.claim_feeding_reminders(timestamptz, integer, interval);
drop table if exists private.feeding_reminder_claims;
drop function if exists public.due_feeding_reminders(timestamptz, integer);
commit;
