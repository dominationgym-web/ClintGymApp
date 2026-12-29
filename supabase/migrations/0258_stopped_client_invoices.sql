-- When a client stops training, the trainer is asked what happens to their
-- invoices too (GRIZZ 2026-12-29: Bianca stopped, but the name stayed in the
-- slots and an invoice stayed on the list).
--
-- stop_client_and_invoices() takes them off the calendar (0207) and settles
-- each unpaid invoice the way the trainer picked, in one go:
--   trained  only what they trained: sessions that came off aren't charged
--   clear    nothing to pay, either way
--   keep     the invoice stays as it is and isn't worked out again
-- undo_client_stop() puts all of it back.

alter table public.session_invoices add column if not exists settled text;
alter table public.session_invoices add column if not exists settled_stop uuid references public.client_stops (id) on delete set null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'session_invoices_settled_check') then
    alter table public.session_invoices add constraint session_invoices_settled_check check (settled in ('clear', 'keep'));
  end if;
end $$;
comment on column public.session_invoices.settled is
  'Set when the client stopped training: clear = nothing to pay, keep = stays as it is. Either way it is not rebuilt.';
create index if not exists session_invoices_settled_stop_idx on public.session_invoices (settled_stop) where settled_stop is not null;
-- Sessions the stop took off an invoice, so Undo only puts those back.
alter table public.client_stops add column if not exists off_sessions uuid[] not null default '{}';

-- A settled invoice is never worked out again.
do $mig$
declare
  d text := pg_get_functiondef('public.build_invoice_core(uuid, uuid, text, date)'::regprocedure);
  a_old text := 'if found and inv.sent_at is not null then';
  a_new text := 'if found and (inv.sent_at is not null or inv.settled is not null) then';
begin
  if position(a_new in d) > 0 then
    return;
  end if;
  if position(a_old in d) = 0 then
    raise exception 'build_invoice_core: place to change not found';
  end if;
  execute replace(d, a_old, a_new);
end
$mig$;

create or replace function public.stop_client_and_invoices(p_client uuid, p_guest text, p_from date, p_invoices jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  gkey text := public.diary_name_key(p_guest);
  res jsonb;
  st public.client_stops;
  c record;
  inv public.session_invoices;
  v_ids uuid[];
  v_out jsonb := '[]'::jsonb;
begin
  -- Checks who's asking and who it's for, then clears the calendar.
  res := public.stop_client_training(p_client, p_guest, p_from);
  select * into st from public.client_stops where id = (res->>'stop_id')::uuid;

  -- Oldest month first: a later invoice can carry credits from an earlier one.
  for c in
    select i.id, x->>'how' as how
    from jsonb_array_elements(coalesce(p_invoices, '[]'::jsonb)) x
    join public.session_invoices i on i.id = (x->>'id')::uuid and i.trainer_id = me
    where i.status <> 'paid'
      and exists (
        select 1 from public.invoice_people(me, i.client_id, i.guest_key) ip
        where (p_client is not null and ip.client_id = p_client)
           or (p_client is null and ip.client_id is null and ip.guest_key = gkey)
      )
    order by i.month
  loop
    if c.how is null or c.how not in ('trained', 'clear', 'keep') then
      raise exception 'Pick what happens to each invoice';
    end if;
    -- An invoice shared with someone else can't be cleared or frozen for both.
    if c.how <> 'trained' and (
      select count(*) from public.session_invoices i, public.invoice_people(me, i.client_id, i.guest_key) ip where i.id = c.id
    ) > 1 then
      raise exception 'That invoice is shared: only their own sessions can come off it';
    end if;

    if c.how = 'trained' then
      select * into inv from public.session_invoices where id = c.id;
      if inv.sent_at is null then
        perform public.rebuild_person_invoice(me, inv.client_id, inv.guest_key, inv.month);
      end if;
      -- Still charged though it won't be or wasn't trained: sessions that came
      -- off a sent invoice, and credits that would have waited for next month.
      select coalesce(array_agg(ls.id), '{}') into v_ids
      from public.live_sessions ls
      where ls.trainer_id = me and ls.invoice_id = c.id and ls.off_to is null
        and (case when p_client is not null then ls.client_id = p_client
                  else ls.client_id is null and public.diary_name_key(ls.guest_name) = gkey end)
        and (ls.status = 'removed' or (ls.status = 'cancelled' and ls.charge = 'credit'))
        and not exists (select 1 from public.session_invoices ci where ci.id = ls.credit_invoice_id and ci.sent_at is not null)
        and exists (
          select 1 from public.session_invoices i, jsonb_array_elements(i.lines) e
          where i.id = c.id and e->>'id' = ls.id::text and e->>'role' = 'charge' and (e->>'amount')::numeric > 0
        );
      if cardinality(v_ids) > 0 then
        perform public.set_sessions_off_invoice(c.id, v_ids, true);
        update public.client_stops set off_sessions = off_sessions || v_ids where id = st.id;
      end if;
    else
      -- What came off isn't credited on a later invoice as well.
      update public.live_sessions set credit_invoice_id = c.id
      where trainer_id = me and invoice_id = c.id and credit_invoice_id is null
        and (status = 'removed' or (status = 'cancelled' and charge = 'credit'));
      update public.session_invoices i
      set settled = c.how,
          extras = case when c.how = 'clear' and i.total <> 0
                        then i.extras || jsonb_build_object('id', 'stopped', 'label', 'Cleared: stopped training', 'amount', -i.total)
                        else i.extras end,
          total = case when c.how = 'clear' then 0 else i.total end
      where i.id = c.id;
    end if;
    update public.session_invoices set settled_stop = st.id, updated_at = now() where id = c.id
    returning * into inv;
    v_out := v_out || jsonb_build_object('id', inv.id, 'month', inv.month, 'total', inv.total, 'how', c.how);
  end loop;
  return res || jsonb_build_object('invoices', v_out);
end;
$$;
revoke execute on function public.stop_client_and_invoices(uuid, text, date, jsonb) from public, anon;
grant execute on function public.stop_client_and_invoices(uuid, text, date, jsonb) to authenticated;

-- The invoice half of Undo, called by undo_client_stop once the sessions are back.
create or replace function public.undo_stop_invoices(p_stop uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  st public.client_stops;
  x record;
  v_clean jsonb;
begin
  select * into st from public.client_stops where id = p_stop;
  -- Sessions back on the calendar are charged again.
  for x in
    select ls.invoice_id, array_agg(ls.id) as ids
    from public.live_sessions ls
    join public.session_invoices i on i.id = ls.invoice_id
    where ls.id = any (st.off_sessions) and ls.trainer_id = st.trainer_id
      and ls.off_to is not null and ls.status <> 'removed'
    group by ls.invoice_id
  loop
    perform public.set_sessions_off_invoice(x.invoice_id, x.ids, false);
  end loop;
  for x in
    select * from public.session_invoices where settled_stop = st.id and trainer_id = st.trainer_id order by month
  loop
    if x.settled is not null then
      update public.live_sessions set credit_invoice_id = null
      where invoice_id = x.id and credit_invoice_id = x.id and off_to is null;
      select coalesce(jsonb_agg(e), '[]'::jsonb) into v_clean from jsonb_array_elements(x.extras) e where e->>'id' <> 'stopped';
      update public.session_invoices
      set settled = null, extras = v_clean, total = charged - credited + public.invoice_extras_total(v_clean)
      where id = x.id;
    end if;
    update public.session_invoices set settled_stop = null, updated_at = now() where id = x.id;
    if x.sent_at is null and x.status = 'draft' then
      perform public.rebuild_person_invoice(x.trainer_id, x.client_id, x.guest_key, x.month);
    end if;
  end loop;
end;
$$;
revoke execute on function public.undo_stop_invoices(uuid) from public, anon, authenticated;

do $mig$
declare
  d text := pg_get_functiondef('public.undo_client_stop(uuid)'::regprocedure);
  a_old text := '  perform public.fill_live_repeats(st.trainer_id);';
  a_new text := E'  perform public.fill_live_repeats(st.trainer_id);\n  perform public.undo_stop_invoices(st.id);';
begin
  if position('undo_stop_invoices' in d) > 0 then
    return;
  end if;
  if position(a_old in d) = 0 then
    raise exception 'undo_client_stop: place to change not found';
  end if;
  execute replace(d, a_old, a_new);
end
$mig$;

-- Booked again after stopping: they're back, so the old stop is closed.
-- Bianca was stopped on 12 November and booked again a minute later; the old
-- stop stayed open, so the app only offered Undo and couldn't stop them again.
-- A catch-up they were still owed doesn't count as coming back.
create or replace function public.live_session_ends_stop()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.client_stops st
  set undone_at = now()
  where st.trainer_id = new.trainer_id and st.undone_at is null and st.from_at <= new.starts_at
    and (case when new.client_id is not null then st.client_id = new.client_id
              else st.client_id is null and st.guest_key = public.diary_name_key(new.guest_name) end);
  return new;
end;
$$;
revoke execute on function public.live_session_ends_stop() from public, anon, authenticated;
drop trigger if exists live_session_ends_stop on public.live_sessions;
create trigger live_session_ends_stop
after insert on public.live_sessions
for each row when (new.status <> 'removed' and new.makeup_for is null)
execute function public.live_session_ends_stop();

update public.client_stops st
set undone_at = now()
where st.undone_at is null
  and exists (
    select 1 from public.live_sessions ls
    where ls.trainer_id = st.trainer_id and ls.created_at > st.created_at and ls.starts_at >= st.from_at and ls.makeup_for is null
      and (case when st.client_id is not null then ls.client_id = st.client_id
                else ls.client_id is null and public.diary_name_key(ls.guest_name) = st.guest_key end)
  );
