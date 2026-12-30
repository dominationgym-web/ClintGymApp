-- Store readiness (Apple guideline 5.1.2(i)), 2026-12-30.
--
-- 1. AI consent. The daily summary, meal plan adapting and history reading
--    send a client's details to Anthropic. That now needs the client's own
--    yes: null = not asked yet, true = agreed, false = said no. Only the
--    client can change it. The edge functions refuse unless it's true.
-- 2. Trainers can apply without location. They pick their country instead,
--    and signup_country_picked lets the owner see it wasn't checked.
--
-- Run this BEFORE the app update goes out: both sign-up forms save these
-- columns, and sign-up fails without them.

alter table public.clients
  add column if not exists ai_consent boolean,
  add column if not exists ai_consent_at timestamptz;

create or replace function public.guard_ai_consent()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    -- Only the client signing themselves up can say yes.
    if auth.uid() is distinct from new.id then
      new.ai_consent := null;
    end if;
    new.ai_consent_at := case when new.ai_consent is not null then now() end;
    return new;
  end if;
  if new.ai_consent is distinct from old.ai_consent then
    if auth.uid() is distinct from old.id then
      raise exception 'only the client can change their AI choice';
    end if;
    new.ai_consent_at := now();
  else
    new.ai_consent_at := old.ai_consent_at;
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_ai_consent() from public, anon, authenticated;

drop trigger if exists clients_guard_ai_consent on public.clients;
create trigger clients_guard_ai_consent
  before insert or update on public.clients
  for each row execute function public.guard_ai_consent();

alter table public.trainers
  add column if not exists signup_country_picked boolean not null default false;

-- Said once, when they apply. A trainer can't clear it afterwards.
create or replace function public.guard_country_picked()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() = old.id then
    new.signup_country_picked := old.signup_country_picked;
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_country_picked() from public, anon, authenticated;

drop trigger if exists trainers_guard_country_picked on public.trainers;
create trigger trainers_guard_country_picked
  before update on public.trainers
  for each row execute function public.guard_country_picked();
