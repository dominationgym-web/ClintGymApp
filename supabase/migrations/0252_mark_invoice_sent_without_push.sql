-- GRIZZ 2026-12-07: "I've sent Jade and Camilla their invoice. But it hasn't
-- allowed me to mark it as sent." He shared it on WhatsApp; the app only
-- offered "Send to Camilla" (a push). This marks an invoice sent the same way
-- as send_session_invoice (same catch-up check, brought up to date, locked)
-- but sends no notification: the trainer already sent it themselves.
create or replace function public.mark_session_invoice_sent(p_id uuid)
returns public.session_invoices
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  inv public.session_invoices;
  tz text;
  n integer;
begin
  select * into inv from public.session_invoices where id = p_id and trainer_id = auth.uid();
  if not found then
    raise exception 'Invoice not found';
  end if;
  if inv.client_id is not null then
    perform public.session_require_trainer(inv.client_id);
  end if;
  tz := public.session_tz(inv.trainer_id);
  select count(*) into n
  from public.live_sessions ls
  where ls.trainer_id = inv.trainer_id
    and exists (
      select 1 from public.invoice_people(inv.trainer_id, inv.client_id, inv.guest_key) ip
      where ls.client_id = ip.client_id
         or (ip.client_id is null and ls.client_id is null and public.diary_name_key(ls.guest_name) = ip.guest_key)
    )
    and ls.charge = 'makeup' and ls.makeup_session_id is null and ls.status in ('cancelled', 'no_show')
    and public.catchup_deadline(ls.starts_at, ls.catchup_until, tz) < (inv.month + interval '1 month')::date
    and public.catchup_deadline(ls.starts_at, ls.catchup_until, tz) < (now() at time zone tz)::date;
  if n > 0 then
    raise exception '% catch-up% not done in time: credit % or move % to next month first (Today › Catch-ups)',
      n, case when n = 1 then '' else 's' end, case when n = 1 then 'it' else 'them' end, case when n = 1 then 'it' else 'them' end;
  end if;
  if inv.sent_at is null then
    inv := public.build_invoice_core(inv.trainer_id, inv.client_id, inv.guest_key, inv.month);
  end if;
  update public.session_invoices
  set status = case when status = 'paid' then 'paid' else 'sent' end,
      sent_at = coalesce(sent_at, now()), updated_at = now()
  where id = inv.id
  returning * into inv;
  return inv;
end;
$$;

grant execute on function public.mark_session_invoice_sent(uuid) to authenticated;
