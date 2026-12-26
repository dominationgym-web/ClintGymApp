-- Exercise videos that didn't match the exercise's name (GRIZZ, 2026-12-25:
-- "make sure all the exercises have the correct guidance and training
-- instructions for the right video and names"). Found by looking at a picture
-- of every video in the library. Only links change; no workout history is
-- touched. The old file names are noted so this can be put back.

-- Showed a straight bar (was close-grip-barbell-curl.mp4).
update public.exercises
set source = 'youtube', external_url = 'https://www.youtube.com/watch?v=-gSM-kqNlUw'
where name = 'EZ-Bar Curl';

-- Showed a squat with no weight; the programs use it as a heavy barbell lift
-- (was pause-squat.mp4).
update public.exercises
set source = 'youtube', external_url = 'https://www.youtube.com/watch?v=9Zzpom4FsD0'
where name = 'Pause Squat';

-- Showed a sit-up on a decline bench (was watch?v=fTxaDVXhMnw).
update public.exercises
set external_url = 'https://www.youtube.com/watch?v=T3XsCC2Td1g'
where name = 'Sit-Up';

-- Showed a standing knee lift and a seated stretch; the programs mean 10 easy
-- minutes on the bike (were cycling-warmup.mp4 and cycling-cooldown.mp4).
update public.exercises
set external_url = 'https://vrasgqqubyurzoknsbgm.supabase.co/storage/v1/object/public/exercise-library/steady-state-ride.mp4'
where name in ('Cycling Warm-Up', 'Cycling Cool-Down');

-- "Hill Climb Repeats" is a cycling video. Speed 1 used it for uphill running
-- sprints, so running gets its own exercise.
insert into public.exercises (name, category, source, external_url, home_friendly, aka, sort_order)
select 'Hill Sprint', 'Cardio', 'youtube', 'https://www.youtube.com/watch?v=iuRkesShAAE', true,
       array['hill sprints', 'uphill sprint', 'hill run', 'hill repeats running'],
       coalesce((select max(e.sort_order) from public.exercises e where e.category = 'Cardio'), 0) + 1
where not exists (select 1 from public.exercises e where lower(e.name) = 'hill sprint');

-- Built-in program only (no trainer's own programs).
update public.program_exercises pe
set exercise_id = h.id, exercise_name = h.name
from public.programs p, public.exercises h, public.exercises old
where pe.program_id = p.id
  and p.trainer_id is null
  and p.name = 'Speed 1 – Acceleration'
  and pe.exercise_id = old.id
  and old.name = 'Hill Climb Repeats'
  and h.name = 'Hill Sprint';
