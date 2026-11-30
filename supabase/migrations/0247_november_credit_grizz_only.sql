-- Fix for 0246 (GRIZZ 2026-11-30): his "clients paid all of November up
-- front" was about his own clients only, but 0246 credited November on every
-- trainer's December drafts (8 of Megan Comley's, including Payal who was on
-- hold for not paying). The one-off November credit now applies only to
-- GRIZZ's own clients. Other trainers' invoices go back to the normal rule.
do $mig$
declare
  d text;
  old_txt text := E'            and r.credit_invoice_id is null and coalesce(r.fee, 0) > 0\n';
  new_txt text := E'            and r.credit_invoice_id is null and coalesce(r.fee, 0) > 0\n'
    || E'            and v_trainer = ''593446f4-653c-4b84-942e-f8e9fb924e4c''::uuid\n'
    || E'            and not exists (select 1 from public.client_away ua where ua.id = r.away_id and ua.unpaid)\n';
begin
  d := pg_get_functiondef('public.build_invoice_core(uuid, uuid, text, date)'::regprocedure);
  if position(old_txt in d) = 0 then
    raise exception 'build_invoice_core: place to change not found';
  end if;
  execute replace(d, old_txt, new_txt);
end
$mig$;
