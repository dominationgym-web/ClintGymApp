-- A new weigh-in updates the client's BMR and calories by itself (GRIZZ,
-- 2026-12-23: "auto adjust their BMR as they load their updated weights").
--
-- Until now a weigh-in (client_body_stats) only went on the graphs. The app
-- works out the BMR from clients.intake_responses.weight_kg and, for the
-- trainer's own diet planner, client_diet_plans.weight_kg. The latest weigh-in
-- now goes into both.
--
-- The food amounts follow too, without the trainer (GRIZZ, 2026-12-23: "the
-- client adds their weight and they must be able to do it all by themselves").
-- meals_weight_kg is the weight the meals were worked out for; at 1 kg or more
-- away from it the amounts move, with the trainer's foods and deficit kept.
-- The trainer's own diet week moves here. The app's plan moves in the app
-- (src/lib/mealsFollowWeight.ts), as its foods live there.

alter table public.client_meal_plans add column if not exists meals_weight_kg numeric;
alter table public.client_diet_plans add column if not exists meals_weight_kg numeric;

-- Plans made before today were worked out for the weight saved now.
update public.client_meal_plans m
set meals_weight_kg = replace(c.intake_responses ->> 'weight_kg', ',', '.')::numeric
from public.clients c
where c.id = m.client_id
  and m.meals_weight_kg is null
  and replace(c.intake_responses ->> 'weight_kg', ',', '.') ~ '^\d{2,3}(\.\d+)?$';

update public.client_diet_plans
set meals_weight_kg = weight_kg
where meals_weight_kg is null and weight_kg is not null;

-- Puts a weight on the client's details and diet planner.
create or replace function public.use_latest_weight(p_client uuid, p_weight numeric)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_weight is null or p_weight < 25 or p_weight > 400 then
    return;
  end if;
  -- An empty intake means the sign-up form isn't filled in yet: leave it empty.
  update public.clients
  set intake_responses = intake_responses || jsonb_build_object('weight_kg', trim_scale(round(p_weight, 1))::text)
  where id = p_client
    and intake_responses is not null
    and intake_responses <> '{}'::jsonb
    and intake_responses ->> 'weight_kg' is distinct from trim_scale(round(p_weight, 1))::text;
  update public.client_diet_plans
  set weight_kg = round(p_weight, 1)
  where client_id = p_client and weight_kg is distinct from round(p_weight, 1);
end;
$$;

revoke execute on function public.use_latest_weight(uuid, numeric) from public, anon, authenticated;

-- The trainer's own diet week for a new weight: every amount moved by the same
-- share as the calorie target. The target counts as at least the safe floor
-- (the BMR, or 1200/1500 kcal: kcalFloor in src/lib/mealPlanMaker.ts), so
-- the food never drops below it because of a new weight.
create or replace function public.own_diet_week_follows_weight(p_client uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  d public.client_diet_plans;
  extra numeric;
  bmr_from numeric;
  bmr_to numeric;
  least_kcal numeric;
  share numeric;
begin
  select * into d from public.client_diet_plans where client_id = p_client for update;
  if not found or d.weight_kg is null or d.meals_weight_kg is null or abs(d.weight_kg - d.meals_weight_kg) < 1
     or d.height_cm is null or d.age is null or d.sex is null
     or not jsonb_path_exists(d.days, '$[*].meals[*].items[*]') then
    return;
  end if;
  extra := 6.25 * d.height_cm - 5 * d.age + case d.sex when 'male' then 5 else -161 end;
  least_kcal := case d.sex when 'male' then 1500 else 1200 end;
  bmr_from := round(10 * d.meals_weight_kg + extra);
  bmr_to := round(10 * d.weight_kg + extra);
  share := greatest(round(bmr_to * d.activity) + d.adjust_kcal, bmr_to, least_kcal)
         / greatest(round(bmr_from * d.activity) + d.adjust_kcal, bmr_from, least_kcal);
  update public.client_diet_plans
  set meals_weight_kg = d.weight_kg,
      updated_at = now(),
      days = (
        select jsonb_agg(
          case when jsonb_typeof(day -> 'meals') = 'array' then jsonb_set(day, '{meals}', (
            select coalesce(jsonb_agg(
              case when jsonb_typeof(meal -> 'items') = 'array' then jsonb_set(meal, '{items}', (
                select coalesce(jsonb_agg(
                  case when jsonb_typeof(item -> 'grams') = 'number' then jsonb_set(item, '{grams}', to_jsonb(
                    -- To 5 g, but small amounts (oils, seeds) to the gram.
                    greatest(1, case when (item ->> 'grams')::numeric * share < 30
                      then round((item ->> 'grams')::numeric * share)
                      else round((item ->> 'grams')::numeric * share / 5) * 5 end)
                  )) else item end order by item_no), '[]'::jsonb)
                from jsonb_array_elements(meal -> 'items') with ordinality as i(item, item_no)
              )) else meal end order by meal_no), '[]'::jsonb)
            from jsonb_array_elements(day -> 'meals') with ordinality as m(meal, meal_no)
          )) else day end order by day_no)
        from jsonb_array_elements(d.days) with ordinality as x(day, day_no)
      )
  where client_id = p_client;
end;
$$;

revoke execute on function public.own_diet_week_follows_weight(uuid) from public, anon, authenticated;

create or replace function public.weigh_in_updates_diet()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  c record;
  height numeric;
  made_for numeric;
  first_name text;
begin
  if new.weight_kg is null or new.weight_kg < 25 or new.weight_kg > 400 then
    return new;
  end if;
  -- An older weight filled in later doesn't change today's numbers.
  if exists (
    select 1 from public.client_body_stats b
    where b.client_id = new.client_id and b.id <> new.id and b.weight_kg is not null and b.measured_on > new.measured_on
  ) then
    return new;
  end if;
  select id, name, trainer_id, created_at, archived_at, intake_responses into c from public.clients where id = new.client_id;
  if not found then
    return new;
  end if;
  -- History from an old app, from before they joined: their sign-up weight is newer.
  if new.import_id is not null and new.measured_on < c.created_at::date then
    return new;
  end if;

  perform public.use_latest_weight(new.client_id, new.weight_kg);

  -- Lighter than is healthy for their height (BMI under 18.5): the food never
  -- goes down by itself. The trainer is told instead, the only time they are.
  select d.height_cm, d.meals_weight_kg into height, made_for from public.client_diet_plans d where d.client_id = new.client_id;
  if height is null and replace(c.intake_responses ->> 'height_cm', ',', '.') ~ '^\d{2,3}(\.\d+)?$' then
    height := replace(c.intake_responses ->> 'height_cm', ',', '.')::numeric;
  end if;
  -- Not every client has the app's plan: without one, the diet week's weight stands.
  made_for := coalesce((select m.meals_weight_kg from public.client_meal_plans m where m.client_id = new.client_id), made_for);
  if height between 100 and 250 and made_for is not null and new.weight_kg <= made_for - 1
     and new.weight_kg / power(height / 100, 2) < 18.5 then
    if c.trainer_id is not null and c.trainer_id <> c.id and c.archived_at is null and new.import_id is null then
      first_name := split_part(btrim(c.name), ' ', 1);
      -- Only the newest one stays unread.
      update public.inbox_items set read_at = now()
      where user_id = c.trainer_id and read_at is null
        and data ->> 'type' = 'weight_change' and data ->> 'clientId' = new.client_id::text;
      perform public.push_to_user(
        c.trainer_id,
        '⚖️ ' || first_name || ' is lighter than is healthy',
        'Now ' || trim_scale(round(new.weight_kg, 1))::text || ' kg. The meals were not made smaller. Tap to check the diet plan.',
        jsonb_build_object('type', 'weight_change', 'clientId', new.client_id)
      );
    end if;
    return new;
  end if;

  perform public.own_diet_week_follows_weight(new.client_id);
  return new;
exception when others then
  -- A weigh-in always saves, whatever happens here.
  raise warning 'weigh_in_updates_diet failed: %', sqlerrm;
  return new;
end;
$$;

revoke execute on function public.weigh_in_updates_diet() from public, anon, authenticated;

create or replace trigger client_body_stats_update_diet
  after insert on public.client_body_stats
  for each row execute function public.weigh_in_updates_diet();

-- Clients who already weighed in since joining: their latest weight counts from today.
do $$
declare
  w record;
begin
  for w in
    select distinct on (b.client_id) b.client_id, b.weight_kg
    from public.client_body_stats b
    join public.clients c on c.id = b.client_id
    where b.weight_kg is not null and b.measured_on >= c.created_at::date
    order by b.client_id, b.measured_on desc, b.created_at desc
  loop
    perform public.use_latest_weight(w.client_id, w.weight_kg);
  end loop;
end;
$$;
