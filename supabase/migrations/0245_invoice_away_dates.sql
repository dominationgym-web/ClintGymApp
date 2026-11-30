-- GRIZZ 2026-11-30: invoices show "away dates for me and for them": the
-- coach's holidays and the client's own away times, for the invoice month and
-- the month before (whose cancellations are credited on this invoice).
-- Worked out whenever an unsent invoice is saved; a sent one keeps what it had.

alter table public.session_invoices add column if not exists away jsonb not null default '[]'::jsonb;

create or replace function public.invoice_away(p_trainer uuid, p_client uuid, p_key text, p_month date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with w as (
    select (date_trunc('month', p_month) - interval '1 month')::date as a,
           (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date as b
  ),
  people as (
    select ip.client_id, ip.guest_key from public.invoice_people(p_trainer, p_client, p_key) ip
  ),
  rows as (
    select 'client' as who, coalesce(c.name, btrim(a.guest_name)) as name,
           greatest(coalesce(a.from_on, a.created_at::date), w.a) as from_on,
           least(coalesce(a.until_on, a.ended_at::date, w.b), w.b) as until_on
    from public.client_away a
    cross join w
    left join public.clients c on c.id = a.client_id
    where a.trainer_id = p_trainer and not a.unpaid
      and exists (select 1 from people p where a.client_id = p.client_id or (p.client_id is null and a.client_id is null and a.guest_key = p.guest_key))
      and coalesce(a.from_on, a.created_at::date) <= w.b
      and coalesce(a.until_on, a.ended_at::date, w.b) >= w.a
      and (a.ended_at is null or a.ended_at::date >= coalesce(a.from_on, a.created_at::date))
    union all
    select 'coach', nullif(btrim(t.reason), ''), greatest(t.holiday_from, w.a), least(t.holiday_until, w.b)
    from public.trainer_time_off t cross join w
    where t.trainer_id = p_trainer and t.holiday_from is not null and t.removed_at is null
      and t.holiday_from <= w.b and t.holiday_until >= w.a
  )
  select coalesce(jsonb_agg(jsonb_build_object('who', who, 'name', name, 'from', from_on, 'until', until_on) order by from_on, who), '[]'::jsonb)
  from rows where from_on <= until_on
$$;
revoke execute on function public.invoice_away(uuid, uuid, text, date) from public, anon, authenticated;

create or replace function public.session_invoices_away()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.sent_at is null then
    new.away := public.invoice_away(new.trainer_id, new.client_id, new.guest_key, new.month);
  end if;
  return new;
end;
$$;

drop trigger if exists session_invoices_away on public.session_invoices;
create trigger session_invoices_away
  before insert or update on public.session_invoices
  for each row execute function public.session_invoices_away();

-- Fill in this month's and next month's unsent invoices now.
update public.session_invoices set updated_at = updated_at
where sent_at is null and month >= date '2026-11-01';
