-- Tapping a trainer notification opens the exact thing it's about (GRIZZ,
-- 2026-12-05). The app needs a little more in each push's data to know where:
-- - a client cancelling, or saying a session didn't happen: the sessionId,
--   so the tap opens that session's sheet;
-- - catch-up reminders, unpaid reminders and signed agreements: an `about`,
--   so the tap opens Today's catch-ups, Invoices, or Clients;
-- - a sore exercise: about = 'pain', so it opens the client's Training alerts
--   rather than their check-ins.
-- Only the data changes: titles and wording stay as they are (bar "Live
-- sessions", the 1 on 1 side's old name).

CREATE OR REPLACE FUNCTION public.cancel_live_session(p_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS live_sessions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  saved public.live_sessions;
  pol text;
  who text;
  why text := nullif(left(btrim(coalesce(p_reason, '')), 500), '');
begin
  select coalesce(p.policy, s.policy, '24h') into pol
  from public.live_sessions ls
  left join public.session_plans p on p.client_id = ls.client_id
  left join public.session_settings s on s.trainer_id = ls.trainer_id
  where ls.id = p_id;
  update public.live_sessions
  set status = 'cancelled', cancelled_by = 'client', cancelled_at = now(), logged_by = 'client',
      charge = public.session_auto_charge(pol, 'client', starts_at, now()), note = why, updated_at = now()
  where id = p_id and client_id = auth.uid() and status = 'booked' and starts_at > now()
  returning * into saved;
  if saved.id is null then
    raise exception 'That session has started, passed or is already cancelled';
  end if;
  select c.name into who from public.clients c where c.id = saved.client_id;
  perform public.push_to_user(
    saved.trainer_id,
    '❌ ' || coalesce(who, 'A client') || ' cancelled ' || public.video_checkin_when(saved.starts_at, public.session_tz(saved.trainer_id)),
    'Gave ' || public.session_notice_text(saved.starts_at, saved.cancelled_at)
      || case saved.charge when 'charge' then '. Late: it will be charged.' when 'credit' then '. In time: it won''t be charged.'
         else '. Open the app to choose charge or credit.' end
      || coalesce(' "' || why || '"', ''),
    jsonb_build_object('type', 'live_session', 'clientId', saved.client_id, 'sessionId', saved.id)
  );
  return saved;
end;
$function$;

CREATE OR REPLACE FUNCTION public.client_confirm_session(p_id uuid, p_happened boolean)
 RETURNS live_sessions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  saved public.live_sessions;
  who text;
begin
  update public.live_sessions
  set client_confirmed_at = case when p_happened then now() else null end,
      client_disputed_at = case when p_happened then null else now() end,
      updated_at = now()
  where id = p_id and client_id = auth.uid() and status = 'done'
  returning * into saved;
  if saved.id is null then
    raise exception 'That session isn''t marked as done';
  end if;
  if not p_happened then
    select c.name into who from public.clients c where c.id = saved.client_id;
    perform public.push_to_user(
      saved.trainer_id,
      coalesce(who, 'A client') || ' says a session didn''t happen',
      public.video_checkin_when(saved.starts_at, public.session_tz(saved.trainer_id)) || '. Tap to check and fix it.',
      jsonb_build_object('type', 'live_session', 'clientId', saved.client_id, 'sessionId', saved.id)
    );
  end if;
  return saved;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sign_session_agreement(p_name text, p_agreement text)
 RETURNS session_agreements
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  p public.session_plans;
  saved public.session_agreements;
  who text;
begin
  select * into p from public.session_plans where client_id = auth.uid();
  if not found then
    raise exception 'Your coach hasn''t set up your sessions yet';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'Type your full name to sign';
  end if;
  insert into public.session_agreements (client_id, trainer_id, signed_name, agreement, fee, per_week, group_size, billing, policy, regular)
  values (p.client_id, p.trainer_id, btrim(p_name), p_agreement, p.fee, p.per_week, p.group_size, p.billing, p.policy, p.regular)
  returning * into saved;
  select c.name into who from public.clients c where c.id = p.client_id;
  perform public.push_to_user(
    p.trainer_id,
    '✍️ ' || coalesce(who, 'A client') || ' signed the session agreement',
    'Signed as ' || saved.signed_name || '.',
    jsonb_build_object('type', 'live_session', 'clientId', p.client_id, 'about', 'agreement')
  );
  return saved;
end;
$function$;

CREATE OR REPLACE FUNCTION public.session_makeup_reminders()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t record;
begin
  for t in
    select ls.trainer_id, count(*) as n,
           string_agg(distinct split_part(c.name, ' ', 1), ', ') as names
    from public.live_sessions ls
    join public.clients c on c.id = ls.client_id and c.trainer_id = ls.trainer_id and c.archived_at is null
    where ls.charge = 'makeup' and ls.makeup_session_id is null
      and ls.starts_at > now() - interval '90 days'
    group by ls.trainer_id
  loop
    perform public.push_to_user(
      t.trainer_id,
      '🔁 Find a gap for ' || t.n || case when t.n = 1 then ' catch-up' else ' catch-ups' end,
      'Owed to ' || t.names || '. Tap to book them in.',
      jsonb_build_object('type', 'live_session', 'about', 'catch_ups')
    );
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.catch_up_deadline_reminders()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t record;
  tz text;
  today date;
  month_end date;
begin
  for t in
    select ls.trainer_id, public.session_tz(ls.trainer_id) as tz,
           array_agg(ls.starts_at) as starts, array_agg(ls.catchup_until) as untils,
           array_agg(split_part(c.name, ' ', 1)) as names
    from public.live_sessions ls
    join public.clients c on c.id = ls.client_id and c.trainer_id = ls.trainer_id and c.archived_at is null
    where ls.charge = 'makeup' and ls.makeup_session_id is null and ls.status in ('cancelled', 'no_show')
      and ls.starts_at > now() - interval '120 days'
    group by ls.trainer_id
  loop
    tz := t.tz;
    today := (now() at time zone tz)::date;
    month_end := (date_trunc('month', today) + interval '1 month' - interval '1 day')::date;
    declare
      overdue integer := 0;
      soon integer := 0;
      who text[] := '{}';
      i integer;
      due date;
    begin
      for i in 1 .. coalesce(array_length(t.starts, 1), 0) loop
        due := public.catchup_deadline(t.starts[i], t.untils[i], tz);
        if due < today then
          overdue := overdue + 1;
          who := who || t.names[i];
        elsif due = month_end then
          soon := soon + 1;
        end if;
      end loop;
      if extract(day from today) = 1 and overdue > 0 then
        perform public.push_to_user(
          t.trainer_id,
          '🔁 ' || overdue || case when overdue = 1 then ' catch-up wasn''t done' else ' catch-ups weren''t done' end || ' last month',
          'For ' || array_to_string(array(select distinct x from unnest(who) x), ', ') || '. Credit them or move them to this month before you send invoices.',
          jsonb_build_object('type', 'live_session', 'about', 'catch_ups')
        );
      elsif today = month_end - 3 and soon > 0 then
        perform public.push_to_user(
          t.trainer_id,
          '🔁 ' || soon || case when soon = 1 then ' catch-up' else ' catch-ups' end || ' to book by the end of the month',
          'Book them in, or you''ll be asked to credit them or move them to next month.',
          jsonb_build_object('type', 'live_session', 'about', 'catch_ups')
        );
      end if;
    end;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hold_unpaid_on_the_14th()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t record;
  tz text;
  today date;
  u record;
  names text[];
  ip record;
begin
  for t in select distinct i.trainer_id from public.session_invoices i where i.status <> 'paid' and i.total > 0 and i.month >= date '2026-12-01'
  loop
    tz := public.session_tz(t.trainer_id);
    today := (now() at time zone tz)::date;
    if extract(day from today) not in (11, 14) then
      continue;
    end if;
    names := '{}';
    for u in select * from public.unpaid_invoice_people(t.trainer_id, today) loop
      names := names || split_part(u.name, ' ', 1);
      if extract(day from today) = 14 then
        for ip in select * from public.invoice_people(t.trainer_id, u.client_id, public.diary_name_key(u.guest_name)) loop
          if ip.client_id is not null then
            perform public.hold_client_for(t.trainer_id, ip.client_id, null);
          else
            perform public.hold_client_for(t.trainer_id, null, coalesce((
              select ls.guest_name from public.live_sessions ls
              where ls.trainer_id = t.trainer_id and ls.client_id is null and public.diary_name_key(ls.guest_name) = ip.guest_key
              order by ls.starts_at desc limit 1), ip.guest_key));
          end if;
        end loop;
      end if;
    end loop;
    if coalesce(array_length(names, 1), 0) = 0 then
      continue;
    end if;
    if extract(day from today) = 11 then
      perform public.push_to_user(
        t.trainer_id,
        '🧾 ' || array_length(names, 1) || case when array_length(names, 1) = 1 then ' client hasn''t paid yet' else ' clients haven''t paid yet' end,
        array_to_string(names, ', ') || '. On the 14th their sessions go on hold. Flip Paid in 1 on 1 › Invoices when the money comes in.',
        jsonb_build_object('type', 'live_session', 'about', 'unpaid')
      );
    else
      perform public.push_to_user(
        t.trainer_id,
        '🚫 On hold today: not paid',
        array_to_string(names, ', ') || '. Their sessions are free to book. Flip Paid in Invoices and they''re booked again.',
        jsonb_build_object('type', 'live_session', 'about', 'unpaid')
      );
    end if;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.notify_exercise_pain()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  who text;
  coach uuid;
  place text;
begin
  select c.name, c.trainer_id into who, coach from public.clients c where c.id = new.client_id;
  if coach is null then
    return new;
  end if;
  place := case new.area when 'core' then 'lower back' when 'wrist' then 'wrist or elbow' when 'ankle' then 'ankle or foot' else new.area end;

  perform public.push_to_user(
    coach,
    coalesce(who, 'A client') || ': ' || new.exercise_name || ' hurts',
    'Their ' || place || ' hurt during ' || new.exercise_name || coalesce(', so they tried ' || new.tried_name || ' instead.', ', so they left it out today.'),
    jsonb_build_object('type', 'checkin_wellbeing', 'clientId', new.client_id, 'about', 'pain')
  );
  return new;
exception when others then
  raise warning 'exercise pain notification failed: %', sqlerrm;
  return new;
end;
$function$;
