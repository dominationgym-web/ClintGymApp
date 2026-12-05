-- Barbell JM Press and EZ Bar JM Press for the triceps (GRIZZ, 2026-12-03:
-- "add a Barbell and EZ JM Press to the triceps workouts. Add link from
-- YouTube"). YouTube demos like 0171, each video checked to work. The
-- existing "JM Press" (own clip) stays as it is, because programs use it.
-- Only added when no exercise of that name exists.

insert into public.exercises (name, category, source, external_url, home_friendly, aka, sort_order)
select v.name, v.category, 'youtube', 'https://www.youtube.com/watch?v=' || v.video, v.home, v.aka,
       coalesce((select max(e.sort_order) from public.exercises e where e.category = v.category), 0) + v.n
from (values
  ('Barbell JM Press', 'Triceps', 'M3aI4xIiNI0', false, array['jm press barbell', 'straight bar jm press', 'jm bench press'], 1),
  ('EZ Bar JM Press', 'Triceps', '-jVOVpxor0w', false, array['ez-bar jm press', 'ez curl bar jm press', 'jm press ez bar'], 2)
) as v(name, category, video, home, aka, n)
where not exists (select 1 from public.exercises e where lower(e.name) = lower(v.name));
