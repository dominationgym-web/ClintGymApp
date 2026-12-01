-- GRIZZ 2026-12-01: tapping ➡️ Next month on a catch-up failed with
-- 'column reference "due" is ambiguous'. live_sessions gained a "due" column
-- (0222), which clashed with this function's local variable inside the
-- UPDATE. Same function, variable renamed.
create or replace function public.decide_catch_up(p_id uuid, p_choice text)
returns public.live_sessions
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  s public.live_sessions;
  tz text;
  v_due date;
begin
  select * into s from public.live_sessions where id = p_id and trainer_id = auth.uid();
  if not found then
    raise exception 'Session not found';
  end if;
  if s.charge is distinct from 'makeup' or s.makeup_session_id is not null then
    raise exception 'There''s no catch-up owed for this session';
  end if;
  tz := public.session_tz(s.trainer_id);
  v_due := public.catchup_deadline(s.starts_at, s.catchup_until, tz);
  if p_choice = 'credit' then
    update public.live_sessions set charge = 'credit', updated_at = now() where id = p_id returning * into s;
  elsif p_choice = 'next' then
    update public.live_sessions
    set catchup_until = greatest(
          (date_trunc('month', v_due) + interval '2 months' - interval '1 day')::date,
          (date_trunc('month', now() at time zone tz) + interval '1 month' - interval '1 day')::date
        ),
        updated_at = now()
    where id = p_id
    returning * into s;
  else
    raise exception 'Pick credit or next month';
  end if;
  return s;
end;
$function$;
