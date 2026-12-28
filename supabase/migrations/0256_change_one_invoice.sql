-- Change one client's invoice (GRIZZ 2026-12-28): some clients already took
-- their December away days off what they paid for December, but the app
-- credits those days on January's invoice, so they'd get them twice.
--
-- 1. A session can be taken off the invoice it was charged on
--    (live_sessions.off_to). The credit then isn't given again next month,
--    and the earlier invoice shows what the client really paid.
-- 2. An invoice can have the trainer's own amounts, off or on top, each with
--    a reason (session_invoices.extras).
-- Both stay when a draft is updated, and both can be undone.

alter table public.live_sessions add column if not exists off_to numeric;
comment on column public.live_sessions.off_to is
  'Trainer took this session off its invoice by hand: what it is billed instead (usually 0). Null = the normal rules.';
alter table public.session_invoices add column if not exists extras jsonb not null default '[]'::jsonb;

create or replace function public.invoice_extras_total(p_extras jsonb)
returns numeric
language sql
immutable
set search_path = public
as $$
  select coalesce(sum((e->>'amount')::numeric), 0) from jsonb_array_elements(coalesce(p_extras, '[]'::jsonb)) e
$$;

-- build_invoice_core: a session taken off is listed at what it's billed
-- instead and never credited or charged later; the extras count in the total.
do $mig$
declare
  d text;
  a_old text := E'      v_charged := v_charged + amt;\n      update public.live_sessions set invoice_id = inv.id, billed = amt where id = r.id;\n';
  a_new text := E'      v_was := null;\n'
    || E'      if r.off_to is not null then\n'
    || E'        v_was := amt;\n'
    || E'        amt := r.off_to;\n'
    || E'        if amt = 0 then role := ''diary''; end if;\n'
    || E'      end if;\n'
    || E'      v_charged := v_charged + amt;\n'
    || E'      update public.live_sessions set invoice_id = inv.id, billed = amt,\n'
    || E'        credit_invoice_id = case when r.off_to is not null then inv.id else credit_invoice_id end\n'
    || E'      where id = r.id;\n';
  b_old text := E'      ''billed'', case when role in (''credit'', ''extra'') then v_billed end\n    );\n';
  b_new text := E'      ''billed'', case when role in (''credit'', ''extra'') then v_billed end\n    )\n'
    || E'    || case when v_was is not null then jsonb_build_object(''off'', true, ''was'', v_was) else ''{}''::jsonb end);\n'
    || E'    v_was := null;\n';
  e_old text := E'    v_lines := v_lines || jsonb_build_object(\n';
  e_new text := E'    v_lines := v_lines || (jsonb_build_object(\n';
  c_old text := E'total = v_charged - v_credited,\n';
  c_new text := E'total = v_charged - v_credited + public.invoice_extras_total(session_invoices.extras),\n';
  d_old text := E'  v_billed numeric;\n';
  d_new text := E'  v_billed numeric;\n  v_was numeric;\n';
begin
  d := pg_get_functiondef('public.build_invoice_core(uuid, uuid, text, date)'::regprocedure);
  if position(a_old in d) = 0 or position(b_old in d) = 0 or position(c_old in d) = 0 or position(d_old in d) = 0
     or position(e_old in d) = 0 then
    raise exception 'build_invoice_core: place to change not found';
  end if;
  execute replace(replace(replace(replace(replace(d, a_old, a_new), b_old, b_new), c_old, c_new), d_old, d_new), e_old, e_new);
end
$mig$;

-- Take sessions off the invoice that charged them, or put them back.
-- p_view is the invoice the trainer has open; it comes back updated.
--   * A credit on an unsent invoice (already deducted by the client): it
--     comes off the earlier invoice instead, so this one doesn't credit it.
--   * A session charged on this invoice: it isn't charged, now or later.
-- A draft is simply worked out again. A sent or paid invoice only has that
-- one line changed, never anything else on it.
create or replace function public.set_sessions_off_invoice(p_view uuid, p_sessions uuid[], p_off boolean)
returns public.session_invoices
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  v public.session_invoices;
  o public.session_invoices;
  s public.live_sessions;
  l jsonb;
  sid uuid;
  v_to numeric;
  v_was numeric;
  v_now numeric;
  o_ids uuid[] := '{}';
  x record;
begin
  select * into v from public.session_invoices where id = p_view and trainer_id = me and (select public.not_unapproved_trainer());
  if not found then
    raise exception 'Invoice not found';
  end if;
  foreach sid in array coalesce(p_sessions, '{}') loop
    select * into s from public.live_sessions where id = sid and trainer_id = me for update;
    if not found or s.invoice_id is null then
      raise exception 'That session isn''t on an invoice';
    end if;
    continue when p_off = (s.off_to is not null);
    select * into o from public.session_invoices where id = s.invoice_id and trainer_id = me for update;
    if not found then
      raise exception 'Invoice not found';
    end if;
    if p_off then
      if s.credit_invoice_id is not null and exists (
        select 1 from public.session_invoices i where i.id = s.credit_invoice_id and i.sent_at is not null
      ) then
        raise exception 'That session is already credited on a sent invoice';
      end if;
      -- From a credit: what's left after the credit. From a charge: nothing.
      select e into l from public.session_invoices i, jsonb_array_elements(i.lines) e
      where i.id = v.id and e->>'id' = sid::text and e->>'role' = 'credit';
      v_to := case when l is null then 0 else greatest(0, (l->>'billed')::numeric + (l->>'amount')::numeric) end;
    end if;
    if o.status = 'draft' then
      update public.live_sessions set off_to = case when p_off then v_to end, updated_at = now() where id = sid;
      if not p_off then
        update public.live_sessions set credit_invoice_id = null where id = sid;
      end if;
    else
      select e into l from jsonb_array_elements(o.lines) e
      where e->>'id' = sid::text and e->>'role' in ('charge', 'diary') limit 1;
      if l is null then
        raise exception 'That session isn''t on an invoice';
      end if;
      v_was := (l->>'amount')::numeric;
      v_now := case when p_off then v_to else coalesce((l->>'was')::numeric, s.fee) end;
      l := case when p_off then l || jsonb_build_object('off', true, 'was', v_was) else l - 'off' - 'was' end
        || jsonb_build_object('amount', v_now, 'role', case when p_off and v_now = 0 then 'diary' else 'charge' end);
      update public.session_invoices i
      set lines = (
            select jsonb_agg(case when e.line->>'id' = sid::text and e.line->>'role' in ('charge', 'diary') then l else e.line end order by e.n)
            from jsonb_array_elements(i.lines) with ordinality as e(line, n)
          ),
          charged = i.charged - v_was + v_now,
          total = i.total - v_was + v_now,
          updated_at = now()
      where i.id = o.id;
      update public.live_sessions
      set off_to = case when p_off then v_to end, billed = v_now,
          credit_invoice_id = case when p_off then o.id end, updated_at = now()
      where id = sid;
    end if;
    o_ids := array_append(o_ids, o.id);
  end loop;
  -- Work out the drafts these sessions are on, then the later unsent ones
  -- that credit them, oldest month first.
  for x in
    select i.trainer_id, i.client_id, i.guest_key, i.month
    from public.session_invoices i
    where i.trainer_id = me and i.sent_at is null
      and ((i.id = any (o_ids) and i.status = 'draft')
           or exists (
             select 1 from public.session_invoices oi
             where oi.id = any (o_ids) and i.month > oi.month
               and (i.id = v.id or i.client_id = oi.client_id or (i.client_id is null and i.guest_key = oi.guest_key)
                    or exists (select 1 from jsonb_array_elements(i.lines) e where e->>'id' = any (p_sessions::text[])))
           ))
    order by i.month
  loop
    perform public.rebuild_person_invoice(x.trainer_id, x.client_id, x.guest_key, x.month);
  end loop;
  select * into v from public.session_invoices where id = p_view;
  return v;
end;
$$;

-- The trainer's own amounts on one invoice: [{id, label, amount}], less than
-- 0 takes off, more adds. The whole list is saved each time.
create or replace function public.set_invoice_extras(p_id uuid, p_extras jsonb)
returns public.session_invoices
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.session_invoices;
  e jsonb;
  clean jsonb := '[]'::jsonb;
  v_label text;
  v_amount numeric;
begin
  if jsonb_typeof(p_extras) is distinct from 'array' or jsonb_array_length(p_extras) > 10 then
    raise exception 'Up to 10 amounts on one invoice';
  end if;
  for e in select * from jsonb_array_elements(p_extras) loop
    v_label := left(btrim(coalesce(e->>'label', '')), 60);
    v_amount := round((e->>'amount')::numeric, 2);
    if v_label = '' then
      raise exception 'Say what the amount is for';
    end if;
    if v_amount is null or v_amount = 0 or abs(v_amount) > 100000 then
      raise exception 'Type an amount, like 600';
    end if;
    clean := clean || jsonb_build_object('id', coalesce(nullif(e->>'id', ''), gen_random_uuid()::text), 'label', v_label, 'amount', v_amount);
  end loop;
  update public.session_invoices i
  set extras = clean,
      total = i.charged - i.credited + public.invoice_extras_total(clean),
      updated_at = now()
  where i.id = p_id and i.trainer_id = auth.uid() and (select public.not_unapproved_trainer())
  returning * into inv;
  if inv.id is null then
    raise exception 'Invoice not found';
  end if;
  return inv;
end;
$$;

revoke execute on function public.invoice_extras_total(jsonb) from public, anon;
revoke execute on function public.set_sessions_off_invoice(uuid, uuid[], boolean) from public, anon;
revoke execute on function public.set_invoice_extras(uuid, jsonb) from public, anon;
grant execute on function public.set_sessions_off_invoice(uuid, uuid[], boolean) to authenticated;
grant execute on function public.set_invoice_extras(uuid, jsonb) to authenticated;
