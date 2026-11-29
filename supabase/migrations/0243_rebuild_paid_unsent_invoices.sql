-- GRIZZ 2026-11-29: he marked a calendar person's November invoice Paid
-- (without sending it), changed their sessions, tapped Update, and the amount
-- didn't change until he flipped Paid off and on again.
--
-- Cause: an invoice was only ever rebuilt while it was a draft, and Paid
-- counted as "locked" even though it had never gone out. Now only a SENT
-- invoice is locked (later changes go on next month's, as before). A paid
-- invoice that was never sent keeps up with changes and stays Paid.
--
-- Both functions are patched in place (one line each) so nothing else in
-- them changes.
do $mig$
declare
  d text;
begin
  d := pg_get_functiondef('public.build_invoice_core(uuid, uuid, text, date)'::regprocedure);
  if position('if found and inv.status <> ''draft'' then' in d) = 0 then
    raise exception 'build_invoice_core: line to change not found';
  end if;
  execute replace(d, 'if found and inv.status <> ''draft'' then', 'if found and inv.sent_at is not null then');

  d := pg_get_functiondef('public.send_session_invoice(uuid)'::regprocedure);
  if position('if inv.status = ''draft'' then' in d) = 0 then
    raise exception 'send_session_invoice: line to change not found';
  end if;
  execute replace(d, 'if inv.status = ''draft'' then', 'if inv.sent_at is null then');
end
$mig$;
