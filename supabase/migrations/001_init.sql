-- Island Pets — Supabase Free Tier Schema & Security Guardrails
-- Strictly stores GameProgress only (PrivateTasks remain device-local).

create table if not exists public.game_saves (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  version integer not null default 1 check (version >= 1),
  progress jsonb not null check (
    octet_length(progress::text) <= 204800
    and not (progress ? 'customTasks')
    and not (progress ? 'strugglingToday')
  ),
  updated_at timestamptz not null default now()
);

alter table public.game_saves enable row level security;

create policy "Users can read own save"
  on public.game_saves for select
  using (auth.uid() = owner_id);

-- Writes go only through optimistic-lock RPC below (no direct insert/update policy).

create or replace function public.upsert_game_progress(
  expected_version integer,
  payload jsonb
)
returns table (new_version integer, saved_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_next integer;
  v_now timestamptz := now();
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  if payload is null or octet_length(payload::text) > 204800 then
    raise exception 'payload_too_large';
  end if;

  if (payload ? 'customTasks') or (payload ? 'strugglingToday') then
    raise exception 'forbidden_private_fields';
  end if;

  if expected_version = 0 then
    insert into public.game_saves (owner_id, version, progress, updated_at)
    values (uid, 1, payload, v_now)
    on conflict (owner_id) do nothing
    returning version into v_next;

    if v_next is null then
      raise exception 'version_conflict';
    end if;
  else
    update public.game_saves
       set version = version + 1,
           progress = payload,
           updated_at = v_now
     where owner_id = uid
       and version = expected_version
    returning version into v_next;

    if v_next is null then
      raise exception 'version_conflict';
    end if;
  end if;

  return query select v_next, v_now;
end;
$$;

revoke all on function public.upsert_game_progress(integer, jsonb) from public;
grant execute on function public.upsert_game_progress(integer, jsonb) to authenticated;

-- Mandatory in-app account deletion for Play Store & App Store compliance.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  delete from public.game_saves where owner_id = uid;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;
