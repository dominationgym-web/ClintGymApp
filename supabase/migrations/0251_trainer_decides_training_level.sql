-- The trainer decides the client's training level (GRIZZ, 2026-12-05: "some
-- clients put themselves as beginner when they're intermediate ... the app
-- suggests a beginner or intermediate, but trainer decides").
--
-- The intake form now asks how long they've trained and which main lifts they
-- can do; the app works out a suggested level and saves it in
-- clients.training_level. The trainer confirms or changes it on the client's
-- Overview, which stamps training_level_set_at. training_level stays the one
-- level everything reads (best-fit programs, foundation offer, no-failure
-- intro, drop-set rounds).

alter table public.clients add column if not exists training_level_set_at timestamptz;

-- Clients still can't change their level once it's set, nor say the trainer set it.
CREATE OR REPLACE FUNCTION public.prevent_client_self_privilege_escalation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() = old.id and auth.uid() <> old.trainer_id then
    if new.access_status is distinct from old.access_status
      or new.trainer_id is distinct from old.trainer_id
      or new.plan_type is distinct from old.plan_type
      or new.plan_started_at is distinct from old.plan_started_at
      or new.plan_expires_at is distinct from old.plan_expires_at
      or new.package_type is distinct from old.package_type
      or new.lifestyle_reset_started_at is distinct from old.lifestyle_reset_started_at
      or new.library_access is distinct from old.library_access
      or new.created_at is distinct from old.created_at
      or (old.consent_accepted_at is not null and new.consent_accepted_at is distinct from old.consent_accepted_at)
      or new.abs_between_sets is distinct from old.abs_between_sets
      or new.abs_all is distinct from old.abs_all
      or new.extra_cardio is distinct from old.extra_cardio
      or new.foundation_status is distinct from old.foundation_status
      or (old.training_level is not null and new.training_level is distinct from old.training_level)
      or new.archived_at is distinct from old.archived_at
      or new.first_stint_ended_at is distinct from old.first_stint_ended_at
      or new.returned_at is distinct from old.returned_at
      or new.first_intake_responses is distinct from old.first_intake_responses
      or new.price_package is distinct from old.price_package
      or new.weigh_in_every is distinct from old.weigh_in_every
      or new.weigh_in_reminded_on is distinct from old.weigh_in_reminded_on
      or new.live_only is distinct from old.live_only
      or new.training_level_set_at is distinct from old.training_level_set_at
    then
      raise exception 'clients cannot modify their own access_status/trainer/plan fields';
    end if;
  end if;
  return new;
end;
$function$;

-- The trainer hears about the app's suggestion, not about their own change.
create or replace function public.notify_training_level()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  first_name text := split_part(new.name, ' ', 1);
  label text := case new.training_level
    when 'never' then 'has never trained'
    when 'beginner' then 'is a beginner'
    when 'intermediate' then 'is intermediate'
    else 'is advanced' end;
begin
  if new.trainer_id is null or new.training_level is null
     or new.training_level is not distinct from (case when tg_op = 'UPDATE' then old.training_level end)
     or auth.uid() is distinct from new.id then
    return new;
  end if;
  perform public.push_to_user(
    new.trainer_id,
    'Training level: ' || first_name,
    'From their answers, the app suggests ' || first_name || ' ' || label || '. Tap to confirm or change it.',
    jsonb_build_object('type', 'training_level', 'client_id', new.id)
  );
  return new;
end;
$$;

revoke execute on function public.notify_training_level() from public, anon, authenticated;
