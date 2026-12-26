-- People can fix a wrong entry (GRIZZ, 2026-12-26: "if you click on the wrong
-- thing, click and hold, and it brings up correction or delete").
--
--   * cardio tests and weigh-ins can be changed, not only taken out, by the
--     client or their trainer.
--   * a corrected weigh-in moves the calories and meals like a new one does,
--     and follow_latest_weight() puts them back on the right weight after one
--     is taken out or moved to another day.
--   * clients can take out a set they logged by mistake: resync_live_day()
--     (0210) now tidies the day for them too.
--   * clients can take out stability sets they logged by mistake.
-- The app does the removing through the policies, so this file has no removal
-- statements of its own.

create policy client_cardio_tests_fix on public.client_cardio_tests
  for update to authenticated
  using (
    client_id = (select auth.uid())
    or exists (select 1 from public.clients c where c.id = client_cardio_tests.client_id and c.trainer_id = (select auth.uid()))
  )
  with check (
    client_id = (select auth.uid())
    or exists (select 1 from public.clients c where c.id = client_cardio_tests.client_id and c.trainer_id = (select auth.uid()))
  );

create policy client_body_stats_fix on public.client_body_stats
  for update to authenticated
  using (
    client_id = (select auth.uid())
    or exists (select 1 from public.clients c where c.id = client_body_stats.client_id and c.trainer_id = (select auth.uid()))
  )
  with check (
    client_id = (select auth.uid())
    or exists (select 1 from public.clients c where c.id = client_body_stats.client_id and c.trainer_id = (select auth.uid()))
  );

create policy "stability logs delete own" on public.stability_logs
  for delete to authenticated
  using (client_id = (select auth.uid()) and public.client_has_access(client_id));

-- A corrected weight counts like a new one (0253).
create or replace trigger client_body_stats_update_diet
  after insert or update of weight_kg, measured_on on public.client_body_stats
  for each row execute function public.weigh_in_updates_diet();

-- After a weigh-in is taken out: the client's details and meals go back to the
-- latest one left. Returns that weight, or null when there is none left, so the
-- app can ask for the right one.
create or replace function public.follow_latest_weight(p_client uuid)
returns numeric
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  latest numeric;
  height numeric;
  made_for numeric;
begin
  if not exists (
    select 1 from public.clients c
    where c.id = p_client and (c.id = auth.uid() or c.trainer_id = auth.uid())
  ) then
    raise exception 'Only the client or their own trainer can do this';
  end if;

  -- The same weigh-ins that count in weigh_in_updates_diet().
  select b.weight_kg into latest
  from public.client_body_stats b
  join public.clients c on c.id = b.client_id
  where b.client_id = p_client
    and b.weight_kg between 25 and 400
    and not (b.import_id is not null and b.measured_on < c.created_at::date)
  order by b.measured_on desc, b.created_at desc
  limit 1;
  if latest is null then
    return null;
  end if;

  perform public.use_latest_weight(p_client, latest);

  -- Lighter than is healthy for their height: the food never goes down by itself.
  select d.height_cm, d.meals_weight_kg into height, made_for
  from public.client_diet_plans d where d.client_id = p_client;
  if height between 100 and 250 and made_for is not null and latest <= made_for - 1
     and latest / power(height / 100, 2) < 18.5 then
    return latest;
  end if;
  perform public.own_diet_week_follows_weight(p_client);
  return latest;
end;
$$;
revoke all on function public.follow_latest_weight(uuid) from public, anon;
grant execute on function public.follow_latest_weight(uuid) to authenticated;

-- As in 0210, and now for the client's own day too.
create or replace function public.resync_live_day(p_client uuid, p_date date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  remaining integer;
begin
  if not exists (
    select 1 from public.clients c
    where c.id = p_client and (c.trainer_id = auth.uid() or c.id = auth.uid())
  ) then
    raise exception 'Only the client or their own trainer can change this day';
  end if;

  -- Working sets numbered 1, 2, 3 again per exercise (warm-ups keep theirs).
  update public.workout_logs w
  set set_number = n.rn
  from (
    select id, row_number() over (partition by exercise_name order by set_number, created_at) as rn
    from public.workout_logs
    where client_id = p_client and log_date = p_date and not coalesce(warm_up, false)
  ) n
  where w.id = n.id and w.set_number <> n.rn;

  select count(*) into remaining
  from public.workout_logs
  where client_id = p_client and log_date = p_date and not coalesce(warm_up, false);

  update public.workout_sessions
  set sets_done = least(remaining, 1000),
      sets_planned = greatest(least(remaining, 1000), sets_planned),
      updated_at = now()
  where client_id = p_client and session_date = p_date and status <> 'missed'
    and (in_person or p_client = auth.uid());

  return remaining;
end;
$$;
revoke all on function public.resync_live_day(uuid, date) from public, anon;
grant execute on function public.resync_live_day(uuid, date) to authenticated;
