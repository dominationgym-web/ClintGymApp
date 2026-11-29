-- GRIZZ 2026-11-29: "we need to be able to send those invoices from the
-- 28th. Else the trainer will get paid too late."
--
-- Paid-in-advance invoices for next month are now made from the 28th
-- (days 28 to 31, once), instead of on the 1st of that month. The trainer
-- gets the usual "invoices are ready" push and checks them before Send all.
-- Paid-after (arrears) invoices still wait for the 1st, when the month is done.
-- On the 1st an advance invoice for the new month is still made if it's
-- missing (say, a client set up on the 30th). Changes in the last few days
-- of the month go on the next invoice, as they already do for advance.
create or replace function public.session_month_end()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  p record;
  t record;
  inv public.session_invoices;
  tz text;
  m date;
  g record;
  dom integer;
begin
  for p in select sp.client_id from public.session_plans sp where sp.active loop
    perform public.fill_regular_sessions(p.client_id);
  end loop;
  for p in
    select sp.*, public.session_tz(sp.trainer_id) as tz
    from public.session_plans sp
    join public.clients c on c.id = sp.client_id and c.trainer_id = sp.trainer_id
  loop
    tz := p.tz;
    dom := extract(day from now() at time zone tz);
    continue when not (dom = 1 or (p.billing = 'advance' and dom >= 28));
    m := case when p.billing = 'advance' and dom >= 28 then (date_trunc('month', now() at time zone tz) + interval '1 month')::date
              when p.billing = 'advance' then date_trunc('month', now() at time zone tz)::date
              else (date_trunc('month', now() at time zone tz) - interval '1 month')::date end;
    continue when exists (select 1 from public.session_invoices i where i.client_id = p.client_id and i.month = m);
    continue when not p.active and not exists (
      select 1 from public.live_sessions ls
      where ls.client_id = p.client_id and ls.status <> 'removed'
        and (ls.invoice_id is null or ls.credit_invoice_id is null)
        and ls.starts_at < (m + interval '1 month')::timestamp at time zone tz
        and ls.starts_at >= (m - interval '1 month')::timestamp at time zone tz
    );
    inv := public.build_session_invoice_for(p.client_id, m);
  end loop;
  for g in
    select ls.trainer_id, public.diary_name_key(ls.guest_name) as k, public.session_tz(ls.trainer_id) as tz,
           coalesce(f.billing, st.billing, 'arrears') as billing
    from public.live_sessions ls
    left join public.diary_name_fees f on f.trainer_id = ls.trainer_id and f.name_key = public.diary_name_key(ls.guest_name)
    left join public.session_settings st on st.trainer_id = ls.trainer_id
    where ls.client_id is null and public.diary_name_real(ls.guest_name) and ls.status <> 'removed'
      and ls.starts_at >= now() - interval '2 months' and ls.starts_at < now() + interval '2 months'
    group by 1, 2, 3, 4
  loop
    dom := extract(day from now() at time zone g.tz);
    continue when not (dom = 1 or (g.billing = 'advance' and dom >= 28));
    m := case when g.billing = 'advance' and dom >= 28 then (date_trunc('month', now() at time zone g.tz) + interval '1 month')::date
              when g.billing = 'advance' then date_trunc('month', now() at time zone g.tz)::date
              else (date_trunc('month', now() at time zone g.tz) - interval '1 month')::date end;
    continue when exists (select 1 from public.session_invoices i where i.trainer_id = g.trainer_id and i.guest_key = g.k and i.month = m);
    continue when exists (select 1 from public.invoice_payer(g.trainer_id, null, g.k));
    continue when not exists (
      select 1 from public.live_sessions ls
      where ls.trainer_id = g.trainer_id and ls.client_id is null and public.diary_name_key(ls.guest_name) = g.k
        and ls.status <> 'removed'
        and ls.starts_at < (m + interval '1 month')::timestamp at time zone g.tz
        and ls.starts_at >= m::timestamp at time zone g.tz
    );
    inv := public.build_invoice_core(g.trainer_id, null, g.k, m);
  end loop;
  for t in
    select i.trainer_id, count(*) as n
    from public.session_invoices i
    where i.status = 'draft' and i.created_at > now() - interval '1 hour'
    group by i.trainer_id
  loop
    perform public.push_to_user(
      t.trainer_id,
      '🧾 ' || t.n || case when t.n = 1 then ' session invoice is' else ' session invoices are' end || ' ready',
      'Check them in 1 on 1 › Invoices, then tap Send all. Nothing goes out until you do.',
      jsonb_build_object('type', 'session_invoices')
    );
  end loop;
end;
$function$;
