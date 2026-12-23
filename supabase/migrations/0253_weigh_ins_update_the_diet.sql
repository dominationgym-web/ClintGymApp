-- A new weigh-in updates the client's BMR and calories by itself (GRIZZ,
-- 2026-12-23: "auto adjust their BMR as they load their updated weights").
--
-- Until now a weigh-in (client_body_stats) only went on the graphs. The app
-- works out the BMR from clients.intake_responses.weight_kg and, for the
-- trainer's own diet planner, client_diet_plans.weight_kg. The latest weigh-in
-- now goes into both.
--
-- The meals themselves wait for the trainer, who stays in control of meal
-- planning (GRIZZ, 2026-11-02). meals_weight_kg is the weight the meals were
-- worked out for; once the client is 2 kg or more away from it their trainer
-- gets a notification, and a card on the Diet tab updates the plan in one tap
-- (WEIGHT_STEP_KG in src/lib/weightUpdate.ts is the same 2 kg).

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

create or replace function public.weigh_in_updates_diet()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  c record;
  made_for numeric;
  change numeric;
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
  select id, name, trainer_id, created_at, archived_at, access_status into c from public.clients where id = new.client_id;
  if not found then
    return new;
  end if;
  -- History from an old app, from before they joined: their sign-up weight is newer.
  if new.import_id is not null and new.measured_on < c.created_at::date then
    return new;
  end if;

  perform public.use_latest_weight(new.client_id, new.weight_kg);

  -- Tell the trainer when the meals are 2 kg or more behind, unless they
  -- typed the weight themselves or it came in with an import.
  if new.import_id is not null or c.trainer_id is null or c.trainer_id = c.id
     or auth.uid() is not distinct from c.trainer_id
     or c.archived_at is not null or c.access_status = 'expired' then
    return new;
  end if;
  -- The trainer's own diet week counts first, as it's the one the client sees.
  select d.meals_weight_kg into made_for
  from public.client_diet_plans d
  where d.client_id = new.client_id and jsonb_path_exists(d.days, '$[*].meals[*].items[*]');
  if not found then
    select m.meals_weight_kg into made_for from public.client_meal_plans m where m.client_id = new.client_id;
  end if;
  change := round(new.weight_kg, 1) - made_for;
  if made_for is null or abs(change) < 2 then
    return new;
  end if;
  first_name := split_part(btrim(c.name), ' ', 1);
  -- Only the newest one stays unread.
  update public.inbox_items set read_at = now()
  where user_id = c.trainer_id and read_at is null
    and data ->> 'type' = 'weight_change' and data ->> 'clientId' = new.client_id::text;
  perform public.push_to_user(
    c.trainer_id,
    '⚖️ ' || first_name || ' is ' || case when change < 0 then 'down ' else 'up ' end || trim_scale(abs(change))::text || ' kg',
    'BMR and calories are updated. Tap to update the meal plan to match.',
    jsonb_build_object('type', 'weight_change', 'clientId', new.client_id)
  );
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

-- Once the trainer has updated the plan or left it, the notification is dealt with.
create or replace function public.clear_weight_change_inbox()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.meals_weight_kg is distinct from old.meals_weight_kg then
    update public.inbox_items i set read_at = now()
    from public.clients c
    where c.id = new.client_id and i.user_id = c.trainer_id and i.read_at is null
      and i.data ->> 'type' = 'weight_change' and i.data ->> 'clientId' = new.client_id::text;
  end if;
  return new;
end;
$$;

revoke execute on function public.clear_weight_change_inbox() from public, anon, authenticated;

create or replace trigger client_meal_plans_clear_weight_change
  after update on public.client_meal_plans
  for each row execute function public.clear_weight_change_inbox();
create or replace trigger client_diet_plans_clear_weight_change
  after update on public.client_diet_plans
  for each row execute function public.clear_weight_change_inbox();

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
