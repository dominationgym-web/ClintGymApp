-- A pair who both miss a session aren't "one trained alone" because another
-- client trained in that slot (found 2026-12-30: Dave and Sharde both missed
-- 21 December and Luanne trained at 08:30, so each was charged the R250
-- balance; Camilla and Jade the same on 15 and 17 December).
--
-- session_due took anyone who trained at the same time for the partner. For
-- a pair set up in session_pairs (0224) it now has to be their own partner,
-- and only the partner is named on their invoice. People without a pair row
-- are priced as before. Same as 0235 otherwise.

create or replace function public.session_due(p_id uuid)
returns table (due numeric, joint text, partners text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.live_sessions;
  o public.live_sessions;
  v_has boolean := false;
  v_fee numeric;
  v_size integer;
  v_total numeric;
  v_solo numeric;
  k text;
  n_partners integer;
  n_trained integer;
  n_coach integer;
  v_paired boolean := false;
  n_mate_trained integer;
  v_mate text;
  pair boolean;
  base numeric;
  balance numeric;
  alone boolean;
begin
  select * into r from public.live_sessions where id = p_id;
  if not found then
    return;
  end if;
  k := public.live_session_kind(r.status, r.starts_at, r.minutes, r.charge, r.cancelled_by);
  -- Their plan: an app client's session plan, or a diary person's (0223).
  if r.client_id is not null then
    select true, sp.fee, sp.group_size, sp.group_total, sp.solo_fee into v_has, v_fee, v_size, v_total, v_solo
    from public.session_plans sp where sp.client_id = r.client_id;
  else
    select true, f.fee, f.group_size, f.group_total, f.solo_fee into v_has, v_fee, v_size, v_total, v_solo
    from public.diary_name_fees f where f.trainer_id = r.trainer_id and f.name_key = public.diary_name_key(r.guest_name);
  end if;

  -- Set up as a pair (0224): only their own partner is "the other one".
  select exists (
    select 1 from public.session_pairs pr
    where pr.trainer_id = r.trainer_id and pr.ended_at is null
      and public.pair_side(pr, r.client_id, public.diary_name_key(r.guest_name)) is not null
  ) into v_paired;

  -- Everyone else booked at the same time (not this client again).
  -- Counted by person, so a session booked twice by mistake is one person.
  select count(distinct q.person),
         count(distinct q.person) filter (where q.kind in ('done', 'unconfirmed', 'booked')),
         count(distinct q.person) filter (where q.kind = 'trainer'),
         string_agg(distinct q.name, ' & '),
         count(distinct q.person) filter (where q.mate and q.kind in ('done', 'unconfirmed', 'booked')),
         string_agg(distinct q.name, ' & ') filter (where q.mate)
  into n_partners, n_trained, n_coach, partners, n_mate_trained, v_mate
  from (
    select public.live_session_kind(x.status, x.starts_at, x.minutes, x.charge, x.cancelled_by) as kind,
           coalesce(x.client_id::text, lower(trim(coalesce(x.guest_name, '')))) as person,
           trim(coalesce(c.name, x.guest_name, '')) as name,
           v_paired and exists (
             select 1 from public.session_pairs pr
             where pr.trainer_id = r.trainer_id and pr.ended_at is null
               and public.pair_side(pr, r.client_id, public.diary_name_key(r.guest_name))
                   <> public.pair_side(pr, x.client_id, public.diary_name_key(x.guest_name))
           ) as mate
    from public.live_sessions x
    left join public.clients c on c.id = x.client_id
    where x.trainer_id = r.trainer_id and x.starts_at = r.starts_at and x.id <> r.id
      and x.status <> 'removed'
      and (x.client_id is distinct from r.client_id or x.client_id is null)
      and not (r.client_id is null and x.client_id is null
               and public.diary_name_key(x.guest_name) = public.diary_name_key(r.guest_name))
  ) q;
  joint := case when n_partners > 0 then 'together' end;
  -- Their partner's name only: another client in the slot isn't named on a
  -- pair's invoice.
  partners := coalesce(v_mate, partners);

  -- Their plan says they train with someone and has an alone price.
  pair := coalesce(v_has, false) and coalesce(v_size, 1) > 1 and v_solo is not null;
  if not pair then
    due := case when k in ('done', 'unconfirmed', 'booked', 'late', 'no_show', 'makeup') then r.fee else 0 end;
    return next;
    return;
  end if;

  -- The group check could have saved the alone price on a session: when they
  -- trained together after all, they pay the together fee.
  base := case when r.fee = v_solo and v_solo <> v_fee then v_fee else r.fee end;
  -- What the one who missed pays when the other trains alone: the together
  -- total less the alone price (R1000 - R750 = R250; R900 - R750 = R150).
  balance := greatest(0, round((coalesce(v_total, v_fee * v_size) - v_solo) / (v_size - 1), 2));
  -- Nobody else trained (a partner the coach cancelled doesn't count: that's
  -- not on them).
  alone := n_trained = 0 and n_coach = 0;

  if r.makeup_for is not null then
    -- A catch-up: alone it's the alone price, with someone the together fee
    -- (GRIZZ 2026-11-18: "a single session on a double will always be
    -- R750"). If the coach cancelled the missed session it keeps the price
    -- it was booked at.
    -- Catch-ups are free (0235): its own price, which is R0 unless the
    -- trainer changed it on purpose.
    due := case when k in ('done', 'unconfirmed', 'booked', 'late', 'no_show', 'makeup') then r.fee else 0 end;
    joint := case when n_partners > 0 then 'together' else 'catch_up' end;
  elsif k in ('done', 'unconfirmed', 'booked') then
    if alone then
      due := v_solo;
      joint := 'alone';
    else
      due := base;
    end if;
  elsif k in ('late', 'no_show', 'notice', 'excused', 'makeup') then
    -- Missed it (late, in time, or with a catch-up to come): if exactly one
    -- other person trained, they paid the alone price, so this one pays the
    -- balance (GRIZZ 2026-11-18: "If one is 750 she pays 250 cancellation
    -- fee"). Otherwise late and catch-up are the together fee, in time free.
    -- For a set-up pair that one person must be their partner (0259).
    -- On the catch-up list they keep the session: their share (0235).
    if k = 'makeup' then
      due := base;
    elsif n_trained = 1 and n_coach = 0 and (not v_paired or n_mate_trained = 1) then
      due := balance;
      joint := 'partner_alone';
    else
      due := case when k in ('late', 'no_show', 'makeup') then base else 0 end;
    end if;
  else
    due := 0;
  end if;
  return next;
end;
$$;
revoke execute on function public.session_due(uuid) from public, anon, authenticated;

-- The saved price (live_sessions.due) of the slots where someone in a pair
-- missed and another client was booked too. Invoices aren't touched here:
-- unsent ones follow when the trainer taps Update, sent ones never change.
do $$
declare
  x record;
begin
  for x in
    select distinct ls.trainer_id, ls.starts_at
    from public.live_sessions ls
    join public.session_pairs pr on pr.trainer_id = ls.trainer_id and pr.ended_at is null
      and public.pair_side(pr, ls.client_id, public.diary_name_key(ls.guest_name)) is not null
    where ls.status in ('cancelled', 'no_show')
      and exists (
        select 1 from public.live_sessions o
        where o.trainer_id = ls.trainer_id and o.starts_at = ls.starts_at and o.status <> 'removed'
          and public.pair_side(pr, o.client_id, public.diary_name_key(o.guest_name)) is null
      )
  loop
    perform public.refresh_slot_due(x.trainer_id, x.starts_at);
  end loop;
end $$;
