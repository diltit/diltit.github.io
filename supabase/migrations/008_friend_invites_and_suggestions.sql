-- Did I Like That? — personal friend invite links and people-you-may-know suggestions.
-- Run this entire file once in the Supabase SQL Editor on an existing database
-- after 007_group_cap_and_profile_grants.sql.
-- It is safe to run again. It does not delete profiles, restaurants, dishes, friendships, or groups.
-- Invite tokens are unguessable. Anonymous clients can look up who sent a valid
-- token, but they still cannot list profiles. Suggestions only return friends of
-- friends, never the whole user base, and never is_admin or email.

create schema if not exists extensions;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto with schema extensions;
  end if;
end $$;

create schema if not exists private;

create table if not exists public.friend_invites (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  token text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friend_invites_token_format check (token ~ '^[a-f0-9]{32,64}$'),
  constraint friend_invites_token_unique unique (token)
);

create table if not exists public.dismissed_friend_suggestions (
  user_id uuid not null references public.profiles (id) on delete cascade,
  suggested_id uuid not null references public.profiles (id) on delete cascade,
  dismissed_at timestamptz not null default now(),
  primary key (user_id, suggested_id),
  constraint dismissed_friend_suggestions_not_self check (user_id <> suggested_id)
);

create index if not exists dismissed_friend_suggestions_suggested_idx
  on public.dismissed_friend_suggestions (suggested_id);

create or replace function private.new_invite_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select encode(extensions.gen_random_bytes(18), 'hex');
$$;

create or replace function private.ensure_friend_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.friend_invites (user_id, token)
  values (new.id, private.new_invite_token())
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists ensure_friend_invite on public.profiles;
create trigger ensure_friend_invite
  after insert on public.profiles
  for each row execute function private.ensure_friend_invite();

insert into public.friend_invites (user_id, token)
select p.id, private.new_invite_token()
from public.profiles p
where not exists (
  select 1 from public.friend_invites i where i.user_id = p.id
);

drop trigger if exists set_friend_invites_updated_at on public.friend_invites;
create trigger set_friend_invites_updated_at
  before update on public.friend_invites
  for each row execute function private.set_updated_at();

alter table public.friend_invites enable row level security;
alter table public.dismissed_friend_suggestions enable row level security;

drop policy if exists "Read your invite token" on public.friend_invites;
create policy "Read your invite token"
  on public.friend_invites for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Read your dismissed suggestions" on public.dismissed_friend_suggestions;
create policy "Read your dismissed suggestions"
  on public.dismissed_friend_suggestions for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.friend_invites from anon, authenticated;
revoke all on table public.dismissed_friend_suggestions from anon, authenticated;
grant select on table public.friend_invites to authenticated;
grant select on table public.dismissed_friend_suggestions to authenticated;

create or replace function public.get_or_create_my_invite()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  existing text;
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  select i.token into existing
  from public.friend_invites i
  where i.user_id = me;

  if existing is not null then
    return existing;
  end if;

  insert into public.friend_invites (user_id, token)
  values (me, private.new_invite_token())
  on conflict (user_id) do update
    set token = public.friend_invites.token
  returning token into existing;

  return existing;
end;
$$;

create or replace function public.reset_my_invite()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  next_token text;
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  next_token := private.new_invite_token();

  insert into public.friend_invites (user_id, token)
  values (me, next_token)
  on conflict (user_id) do update
    set token = excluded.token,
        updated_at = pg_catalog.now();

  return next_token;
end;
$$;

create or replace function public.lookup_friend_invite(p_token text)
returns table (
  id uuid,
  display_name text,
  handle text,
  avatar_color text,
  avatar_url text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  clean text := lower(btrim(coalesce(p_token, '')));
begin
  if clean !~ '^[a-f0-9]{32,64}$' then
    return;
  end if;

  return query
  select p.id, p.display_name, p.handle, p.avatar_color, p.avatar_url
  from public.friend_invites i
  join public.profiles p on p.id = i.user_id
  where i.token = clean;
end;
$$;

create or replace function public.accept_friend_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  clean text := lower(btrim(coalesce(p_token, '')));
  inviter public.profiles%rowtype;
  existing public.friendships%rowtype;
  inviter_json jsonb;
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  if clean !~ '^[a-f0-9]{32,64}$' then
    return jsonb_build_object('status', 'invalid', 'inviter', null);
  end if;

  select p.* into inviter
  from public.friend_invites i
  join public.profiles p on p.id = i.user_id
  where i.token = clean;

  if not found then
    return jsonb_build_object('status', 'invalid', 'inviter', null);
  end if;

  inviter_json := jsonb_build_object(
    'id', inviter.id,
    'display_name', inviter.display_name,
    'handle', inviter.handle,
    'avatar_color', inviter.avatar_color,
    'avatar_url', inviter.avatar_url
  );

  if inviter.id = me then
    return jsonb_build_object('status', 'self', 'inviter', inviter_json);
  end if;

  select f.* into existing
  from public.friendships f
  where (f.requester_id = me and f.addressee_id = inviter.id)
     or (f.requester_id = inviter.id and f.addressee_id = me);

  if found then
    if existing.status = 'accepted' then
      return jsonb_build_object('status', 'already_friends', 'inviter', inviter_json);
    end if;
    if existing.addressee_id = me and existing.status = 'pending' then
      update public.friendships
      set status = 'accepted'
      where id = existing.id
        and addressee_id = me
        and status = 'pending';
      return jsonb_build_object('status', 'accepted', 'inviter', inviter_json);
    end if;
    return jsonb_build_object('status', 'outgoing_pending', 'inviter', inviter_json);
  end if;

  insert into public.friendships (requester_id, addressee_id, status)
  values (me, inviter.id, 'pending');

  return jsonb_build_object('status', 'requested', 'inviter', inviter_json);
end;
$$;

create or replace function public.people_you_may_know()
returns table (
  id uuid,
  display_name text,
  handle text,
  avatar_color text,
  avatar_url text,
  mutual_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  return query
  with my_friends as (
    select case
      when f.requester_id = me then f.addressee_id
      else f.requester_id
    end as friend_id
    from public.friendships f
    where f.status = 'accepted'
      and (f.requester_id = me or f.addressee_id = me)
  ),
  candidates as (
    select
      case
        when f.requester_id = mf.friend_id then f.addressee_id
        else f.requester_id
      end as candidate_id,
      mf.friend_id
    from my_friends mf
    join public.friendships f
      on f.status = 'accepted'
     and (f.requester_id = mf.friend_id or f.addressee_id = mf.friend_id)
  ),
  ranked as (
    select
      c.candidate_id,
      count(distinct c.friend_id)::integer as mutual_count
    from candidates c
    where c.candidate_id <> me
      and not exists (
        select 1
        from public.friendships p
        where (p.requester_id = me and p.addressee_id = c.candidate_id)
           or (p.requester_id = c.candidate_id and p.addressee_id = me)
      )
      and not exists (
        select 1
        from public.dismissed_friend_suggestions d
        where d.user_id = me
          and d.suggested_id = c.candidate_id
      )
    group by c.candidate_id
  )
  select
    p.id,
    p.display_name,
    p.handle,
    p.avatar_color,
    p.avatar_url,
    r.mutual_count
  from ranked r
  join public.profiles p on p.id = r.candidate_id
  order by r.mutual_count desc, p.display_name, p.handle
  limit 24;
end;
$$;

create or replace function public.dismiss_friend_suggestion(p_suggested_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;
  if p_suggested_id is null or p_suggested_id = me then
    raise exception 'Pick someone else.';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_suggested_id) then
    raise exception 'That person is gone.';
  end if;

  insert into public.dismissed_friend_suggestions (user_id, suggested_id)
  values (me, p_suggested_id)
  on conflict (user_id, suggested_id) do nothing;
end;
$$;

revoke all on function private.new_invite_token() from public, anon, authenticated;
grant execute on function private.new_invite_token() to service_role;

revoke all on function private.ensure_friend_invite() from public, anon;
grant execute on function private.ensure_friend_invite() to authenticated, service_role;

revoke all on function public.get_or_create_my_invite() from public, anon;
grant execute on function public.get_or_create_my_invite() to authenticated, service_role;

revoke all on function public.reset_my_invite() from public, anon;
grant execute on function public.reset_my_invite() to authenticated, service_role;

revoke all on function public.lookup_friend_invite(text) from public;
grant execute on function public.lookup_friend_invite(text) to anon, authenticated, service_role;

revoke all on function public.accept_friend_invite(text) from public, anon;
grant execute on function public.accept_friend_invite(text) to authenticated, service_role;

revoke all on function public.people_you_may_know() from public, anon;
grant execute on function public.people_you_may_know() to authenticated, service_role;

revoke all on function public.dismiss_friend_suggestion(uuid) from public, anon;
grant execute on function public.dismiss_friend_suggestion(uuid) to authenticated, service_role;
