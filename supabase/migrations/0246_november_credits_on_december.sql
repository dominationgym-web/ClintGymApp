-- GRIZZ 2026-11-30: "So we track them in November, but then deduct and
-- credit accordingly in December." Clients paid all of November up front
-- (he confirmed), but the app made November's invoices late in the month and
-- left off what was already cancelled in time or cancelled by the coach, so
-- nothing came off December.
--
-- December's invoice (advance billing) now credits those November sessions:
-- cancelled in time, missed and credited, or cancelled by the coach, never
-- charged on November's invoice, for people who had a November invoice.
-- From December on the normal rule already does this (0201/0202: the month
-- is charged in full and cancellations come off the next month).
-- Away sessions are on the catch-up list: tapping Credit takes them off.
do $mig$
declare
  d text;
  old_txt text := E'      elsif r.in_month then\n        role := ''diary'';\n      end if;\n    elsif r.credit_invoice_id is null';
  new_txt text := E'      elsif kind in (''notice'', ''excused'', ''trainer'') and bill = ''advance'' and m = date ''2026-12-01''\n'
    || E'            and r.starts_at >= date ''2026-11-01''::timestamp at time zone tz and r.starts_at < m_start\n'
    || E'            and r.credit_invoice_id is null and coalesce(r.fee, 0) > 0\n'
    || E'            and exists (select 1 from public.session_invoices pi where pi.trainer_id = v_trainer and pi.month = date ''2026-11-01''\n'
    || E'                        and (pi.client_id = any (v_people) or pi.guest_key = any (v_keys))) then\n'
    || E'        -- November paid in full up front, credited on December (GRIZZ, 2026-11-30, 0246).\n'
    || E'        role := ''credit'';\n'
    || E'        amt := -r.fee;\n'
    || old_txt;
begin
  d := pg_get_functiondef('public.build_invoice_core(uuid, uuid, text, date)'::regprocedure);
  if position(old_txt in d) = 0 then
    raise exception 'build_invoice_core: place to change not found';
  end if;
  execute replace(d, old_txt, new_txt);
end
$mig$;
