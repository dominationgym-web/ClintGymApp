-- Fitness tests timed live in the app (GRIZZ, 2026-12-30: "they push start,
-- then 30 minutes it stops, and then it asks distance covered ... within the
-- next 30 seconds ... and possibly even average heart rate").
--
--   * avg_heart_rate: average over the test, from a connected monitor or typed.
--   * timed_live: the app's clock ran the whole test, so there were no rests off the clock.
--   * put_in_late: the distance came after the 30 seconds were up.
-- Tests already saved, and ones logged by hand, stay timed_live = false.

alter table public.client_cardio_tests
  add column if not exists avg_heart_rate integer check (avg_heart_rate between 30 and 240),
  add column if not exists timed_live boolean not null default false,
  add column if not exists put_in_late boolean not null default false;
