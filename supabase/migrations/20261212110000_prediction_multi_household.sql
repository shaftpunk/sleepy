begin;
-- Preserve enrollment, observations, their foreign keys, grants and RLS.
-- The existing household_id unique constraint remains for dependent foreign keys.
alter table public.prediction_pilot drop constraint prediction_pilot_pkey;
alter table public.prediction_pilot drop column singleton;
alter table public.prediction_pilot add primary key (household_id);
-- Enrollment remains explicit. No households are enrolled by this migration.
commit;
