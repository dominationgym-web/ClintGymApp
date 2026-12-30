-- Missing exercises (GRIZZ, 2026-12-28: a list of 22 to check and add, "make
-- sure they have the correct link to the exercises and correct description").
-- Eleven were missing, plus a chest listing of the close-grip barbell press. The rest were in under another name, so they get his
-- names as other names (aka) and search finds them. YouTube demos like 0171,
-- each checked against stills from the video. No video of the straight bar
-- and single-arm between-the-legs curls was found, so those two have none
-- rather than one that shows something else.
-- Guides: src/lib/exerciseGuides/. Only added when no exercise of that name exists.

insert into public.exercises (name, category, source, external_url, home_friendly, aka, sort_order)
select v.name, v.category,
       case when v.video is null then 'own_library' else 'youtube' end,
       'https://www.youtube.com/watch?v=' || v.video,
       v.home, v.aka,
       coalesce((select max(e.sort_order) from public.exercises e where e.category = v.category), 0) + v.n
from (values
  ('Single-Leg Pickup', 'Posterior Chain', 'oN4-Jj8cJhg', true, array['single leg pick up', 'one leg pickup', 'cone pick up', 'single leg floor touch'], 1),
  ('Weighted Single-Leg Pickup', 'Posterior Chain', '9IZdFHafarE', true, array['weighted single leg pick up', 'single leg ball pick up', 'one leg weighted pickup'], 2),
  ('Single-Leg Squat Jump', 'Plyometrics', 'obX4aynroBU', true, array['single leg squat jump', 'one leg squat jump', 'single leg jump squat'], 1),
  ('Medium-Grip Seated Cable Row', 'Pull', 'rDYbbgsKueg', false, array['seated row medium grip', 'overhand seated row', 'straight bar seated row'], 1),
  ('Underhand Seated Cable Row', 'Pull', 'gNGO935SBok', false, array['seated row underhand', 'reverse grip seated row', 'supinated cable row'], 2),
  ('Machine Lat Pulldown', 'Pull', 'TRC5LCYi6W0', false, array['machine lat pull down', 'plate loaded pulldown', 'hammer strength pulldown', 'iso-lateral pulldown'], 3),
  ('EZ-Bar Cable Pushdown', 'Triceps', '5qdULwCvYEs', false, array['tricep ez bar cable extension', 'ez bar tricep pushdown', 'ez bar triceps extension'], 1),
  ('Lying Cable Triceps Extension', 'Triceps', 'SzQ9_1fwVZ0', false, array['lying cable tricep extension', 'cable skull crusher', 'cable skullcrusher'], 2),
  ('Between-the-Legs EZ-Bar Cable Curl', 'Biceps', 'yNkCbVLSUDI', false, array['between the leg cable curl ez bar', 'facing away cable curl', 'cable through legs curl'], 1),
  ('Between-the-Legs Straight-Bar Cable Curl', 'Biceps', null, false, array['between the leg cable curl straight bar', 'facing away cable curl', 'cable through legs curl'], 2),
  ('Between-the-Legs Single-Arm Cable Curl', 'Biceps', null, false, array['between the leg cable curl single', 'one arm facing away cable curl', 'cable through legs curl'], 3)
) as v(name, category, video, home, aka, n)
where not exists (select 1 from public.exercises e where lower(e.name) = lower(v.name));

-- Close grip chest press: GRIZZ meant the barbell one ("Close grip Barbell
-- Press instead of machine press"). Listed under Chest, with the same clip as
-- the triceps one (Close-Grip Bench Press), because it is the same lift.
insert into public.exercises (name, category, source, external_url, home_friendly, aka, sort_order)
select 'Close-Grip Barbell Chest Press', 'Push', t.source, t.external_url, t.home_friendly,
       array['close grip chest press', 'close grip barbell press', 'narrow grip chest press'],
       coalesce((select max(e.sort_order) from public.exercises e where e.category = 'Push'), 0) + 1
from public.exercises t
where t.name = 'Close-Grip Bench Press'
  and not exists (select 1 from public.exercises e where lower(e.name) = lower('Close-Grip Barbell Chest Press'));

-- Already in the library: add his names, keeping the other names they have.
update public.exercises e
set aka = e.aka || array(select a from unnest(v.aka) as a where not a = any (e.aka))
from (values
  ('Jumping Lunge', array['alt lunge jump', 'alternating lunge jump']),
  ('Dumbbell Chest Fly', array['flat dumbbell fly', 'flat dumbell fly', 'flat dumbbell flye']),
  ('Dumbbell Incline Chest Fly', array['incline dumbbell fly', 'incline dumbell fly', 'incline dumbbell flye']),
  ('Dumbbell Decline Chest Fly', array['decline dumbbell fly', 'decline dumbell fly', 'decline dumbbell flye']),
  ('Triceps Dip', array['bodyweight triceps dips', 'close grip dips']),
  ('Chest Dip', array['bodyweight chest dips', 'wide grip dips']),
  ('Close-Grip Bench Press', array['close grip tricep press', 'close grip triceps press']),
  ('Wide-Grip Lat Pulldown', array['lat pulldown wide']),
  ('Close-Grip Lat Pulldown', array['lat pulldown close', 'narrow grip lat pulldown']),
  ('Reverse-Grip Lat Pulldown', array['lat pulldown underhand']),
  ('Wide-Grip Seated Cable Row', array['seated row wide grip']),
  ('Hammer Strength Iso-Lateral Row', array['supported machine seated row', 'chest supported machine row']),
  ('Cable Bar Pushdown', array['tricep straight bar cable extension', 'straight bar triceps extension'])
) as v(name, aka)
where e.name = v.name;
