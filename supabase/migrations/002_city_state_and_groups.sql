-- Did I Like That? — city, state, and groups
-- Run this entire file once in the Supabase SQL Editor on an existing database
-- that was created from supabase/schema.sql.
-- It is safe to run again. It does not delete restaurants, dishes, or neighborhood values.
-- If later migrations have already been applied, the block at the end of this
-- file restores the current group, membership, and profile rules so a re-run
-- cannot reopen archived groups or anonymous profile dumps.

create schema if not exists extensions;

-- Keep pg_trgm in the extensions schema. Moving it preserves existing indexes.
do $$
declare
  current_schema text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_trgm') then
    create extension pg_trgm with schema extensions;
  else
    select n.nspname into current_schema
    from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pg_trgm';
    if current_schema is distinct from 'extensions' then
      alter extension pg_trgm set schema extensions;
    end if;
  end if;
end $$;

-- Neighborhood stays. City and state are the fields the app edits and searches.
alter table public.restaurants add column if not exists city text;
alter table public.restaurants add column if not exists state text;

update public.restaurants set city = '' where city is null;
update public.restaurants set state = '' where state is null;

alter table public.restaurants alter column city set default '';
alter table public.restaurants alter column state set default '';
alter table public.restaurants alter column city set not null;
alter table public.restaurants alter column state set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'restaurants_city_length') then
    alter table public.restaurants
      add constraint restaurants_city_length check (char_length(city) <= 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'restaurants_state_length') then
    alter table public.restaurants
      add constraint restaurants_state_length check (char_length(state) <= 40);
  end if;
end $$;

create index if not exists restaurants_state_idx on public.restaurants (lower(state));
create index if not exists restaurants_city_state_idx on public.restaurants (lower(state), lower(city));
create index if not exists restaurants_city_trgm_idx
  on public.restaurants using gin (city extensions.gin_trgm_ops);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles (id) on delete set null,
  name text not null,
  description text not null default '',
  city text not null default '',
  state text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint groups_name_length check (char_length(btrim(name)) between 1 and 60),
  constraint groups_description_length check (char_length(description) <= 280),
  constraint groups_city_length check (char_length(city) <= 80),
  constraint groups_state_length check (char_length(state) <= 40)
);

create table if not exists public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member',
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint group_members_role_check check (role in ('admin', 'member')),
  constraint group_members_status_check check (status in ('pending', 'approved', 'declined')),
  constraint group_members_admin_approved check (role <> 'admin' or status = 'approved'),
  constraint group_members_unique unique (group_id, user_id)
);

create table if not exists public.group_recommendations (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  from_user_id uuid not null references public.profiles (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  dish_name text not null,
  note text not null default '',
  dish_entry_id uuid references public.dish_entries (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint group_recommendations_dish_length check (char_length(btrim(dish_name)) between 1 and 80),
  constraint group_recommendations_note_length check (char_length(note) <= 280)
);

create index if not exists groups_created_by_idx on public.groups (created_by);
create index if not exists groups_state_city_idx on public.groups (lower(state), lower(city));
create index if not exists groups_name_trgm_idx on public.groups using gin (name extensions.gin_trgm_ops);

create index if not exists group_members_user_idx on public.group_members (user_id);
create index if not exists group_members_group_idx on public.group_members (group_id);
create index if not exists group_members_group_status_idx on public.group_members (group_id, status);
create index if not exists group_members_approved_user_idx
  on public.group_members (user_id, group_id)
  where status = 'approved';

create index if not exists group_recommendations_group_idx
  on public.group_recommendations (group_id, created_at desc);
create index if not exists group_recommendations_from_idx on public.group_recommendations (from_user_id);
create index if not exists group_recommendations_restaurant_idx on public.group_recommendations (restaurant_id);
create index if not exists group_recommendations_dish_entry_idx on public.group_recommendations (dish_entry_id);

-- Functions below reference the new tables. Skip body checks so a re-run can
-- replace helpers even if a later statement is what finishes the tables.
set check_function_bodies = off;

create or replace function private.shares_group(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select a is not null
    and b is not null
    and a <> b
    and (
      a = (select auth.uid())
      or b = (select auth.uid())
    )
    and exists (
      select 1
      from public.group_members mine
      join public.group_members theirs on theirs.group_id = mine.group_id
      where mine.user_id = (select auth.uid())
        and mine.status = 'approved'
        and theirs.status = 'approved'
        and theirs.user_id = case
          when a = (select auth.uid()) then b
          else a
        end
    );
$$;

create or replace function private.is_group_admin(target_group uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members m
    where m.group_id = target_group
      and m.user_id = (select auth.uid())
      and m.role = 'admin'
      and m.status = 'approved'
  );
$$;

create or replace function private.is_approved_member(target_group uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members m
    where m.group_id = target_group
      and m.user_id = (select auth.uid())
      and m.status = 'approved'
  );
$$;

create or replace function private.add_group_creator_as_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.group_members (group_id, user_id, role, status)
  values (new.id, new.created_by, 'admin', 'approved')
  on conflict (group_id, user_id) do update
    set role = 'admin',
        status = 'approved';
  return new;
end;
$$;

create or replace function private.guard_group_member()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  remaining integer;
  removing_admin boolean := false;
begin
  if tg_op = 'UPDATE' then
    if new.group_id is distinct from old.group_id or new.user_id is distinct from old.user_id then
      raise exception 'group membership identity cannot change';
    end if;
    removing_admin := old.role = 'admin'
      and old.status = 'approved'
      and (new.role <> 'admin' or new.status <> 'approved');
  elsif tg_op = 'DELETE' then
    removing_admin := old.role = 'admin' and old.status = 'approved';
  end if;

  if removing_admin then
    select count(*) into remaining
    from public.group_members
    where group_id = old.group_id
      and role = 'admin'
      and status = 'approved'
      and id <> old.id;
    if remaining = 0 then
      raise exception 'A group needs at least one admin';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function private.freeze_group_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.created_by is distinct from old.created_by then
    raise exception 'group owner cannot change';
  end if;
  return new;
end;
$$;

set check_function_bodies = on;

drop trigger if exists set_groups_updated_at on public.groups;
create trigger set_groups_updated_at
  before update on public.groups
  for each row execute function private.set_updated_at();

drop trigger if exists set_group_members_updated_at on public.group_members;
create trigger set_group_members_updated_at
  before update on public.group_members
  for each row execute function private.set_updated_at();

drop trigger if exists add_group_creator_as_admin on public.groups;
create trigger add_group_creator_as_admin
  after insert on public.groups
  for each row execute function private.add_group_creator_as_admin();

drop trigger if exists guard_group_member on public.group_members;
create trigger guard_group_member
  before update or delete on public.group_members
  for each row execute function private.guard_group_member();

drop trigger if exists freeze_group_owner on public.groups;
create trigger freeze_group_owner
  before update on public.groups
  for each row execute function private.freeze_group_owner();

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_recommendations enable row level security;

-- Replace existing policies so auth.uid() is planned once per query.
drop policy if exists "Read profiles" on public.profiles;
create policy "Read profiles"
  on public.profiles for select
  to anon, authenticated
  using (true);

drop policy if exists "Edit your profile" on public.profiles;
create policy "Edit your profile"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "Read restaurants" on public.restaurants;
create policy "Read restaurants"
  on public.restaurants for select
  to authenticated
  using (true);

drop policy if exists "Add restaurants" on public.restaurants;
create policy "Add restaurants"
  on public.restaurants for insert
  to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists "Edit restaurants you added" on public.restaurants;
create policy "Edit restaurants you added"
  on public.restaurants for update
  to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

drop policy if exists "Delete restaurants you added" on public.restaurants;
create policy "Delete restaurants you added"
  on public.restaurants for delete
  to authenticated
  using (created_by = (select auth.uid()));

drop policy if exists "Read your dishes and your friends dishes" on public.dish_entries;
drop policy if exists "Read dishes you, friends, or group mates logged" on public.dish_entries;
create policy "Read dishes you, friends, or group mates logged"
  on public.dish_entries for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.are_friends(user_id, (select auth.uid())))
    or (select private.shares_group(user_id, (select auth.uid())))
  );

drop policy if exists "Log your own dishes" on public.dish_entries;
create policy "Log your own dishes"
  on public.dish_entries for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Edit your own dishes" on public.dish_entries;
create policy "Edit your own dishes"
  on public.dish_entries for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Delete your own dishes" on public.dish_entries;
create policy "Delete your own dishes"
  on public.dish_entries for delete
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Read your friendships" on public.friendships;
create policy "Read your friendships"
  on public.friendships for select
  to authenticated
  using (requester_id = (select auth.uid()) or addressee_id = (select auth.uid()));

drop policy if exists "Send a friend request" on public.friendships;
create policy "Send a friend request"
  on public.friendships for insert
  to authenticated
  with check (requester_id = (select auth.uid()) and status = 'pending');

drop policy if exists "Accept a request sent to you" on public.friendships;
create policy "Accept a request sent to you"
  on public.friendships for update
  to authenticated
  using (addressee_id = (select auth.uid()))
  with check (addressee_id = (select auth.uid()) and status = 'accepted');

drop policy if exists "Cancel decline or unfriend" on public.friendships;
create policy "Cancel decline or unfriend"
  on public.friendships for delete
  to authenticated
  using (requester_id = (select auth.uid()) or addressee_id = (select auth.uid()));

drop policy if exists "Read recommendations you sent or received" on public.recommendations;
create policy "Read recommendations you sent or received"
  on public.recommendations for select
  to authenticated
  using (from_user_id = (select auth.uid()) or to_user_id = (select auth.uid()));

drop policy if exists "Recommend a dish to a friend" on public.recommendations;
create policy "Recommend a dish to a friend"
  on public.recommendations for insert
  to authenticated
  with check (
    from_user_id = (select auth.uid())
    and (select private.are_friends(from_user_id, to_user_id))
  );

drop policy if exists "Dismiss a recommendation" on public.recommendations;
create policy "Dismiss a recommendation"
  on public.recommendations for delete
  to authenticated
  using (from_user_id = (select auth.uid()) or to_user_id = (select auth.uid()));

drop policy if exists "Read your want to try list" on public.want_to_try;
create policy "Read your want to try list"
  on public.want_to_try for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Save a dish to try" on public.want_to_try;
create policy "Save a dish to try"
  on public.want_to_try for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and (
      recommendation_id is null
      or exists (
        select 1
        from public.recommendations r
        where r.id = recommendation_id
          and r.to_user_id = (select auth.uid())
      )
    )
  );

drop policy if exists "Remove a dish you wanted to try" on public.want_to_try;
create policy "Remove a dish you wanted to try"
  on public.want_to_try for delete
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Read groups" on public.groups;
create policy "Read groups"
  on public.groups for select
  to authenticated
  using (true);

drop policy if exists "Create a group" on public.groups;
create policy "Create a group"
  on public.groups for insert
  to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists "Admins edit their group" on public.groups;
create policy "Admins edit their group"
  on public.groups for update
  to authenticated
  using ((select private.is_group_admin(id)))
  with check ((select private.is_group_admin(id)));

drop policy if exists "Read memberships you can see" on public.group_members;
create policy "Read memberships you can see"
  on public.group_members for select
  to authenticated
  using (
    status = 'approved'
    or user_id = (select auth.uid())
    or (select private.is_group_admin(group_id))
  );

drop policy if exists "Request to join a group" on public.group_members;
create policy "Request to join a group"
  on public.group_members for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and role = 'member'
    and status = 'pending'
  );

drop policy if exists "Admins review other members" on public.group_members;
create policy "Admins review other members"
  on public.group_members for update
  to authenticated
  using (
    user_id <> (select auth.uid())
    and (select private.is_group_admin(group_id))
  )
  with check (
    user_id <> (select auth.uid())
    and (select private.is_group_admin(group_id))
  );

drop policy if exists "Ask again after a decline" on public.group_members;
create policy "Ask again after a decline"
  on public.group_members for update
  to authenticated
  using (
    user_id = (select auth.uid())
    and status = 'declined'
    and role = 'member'
  )
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and role = 'member'
  );

drop policy if exists "Leave a group or cancel your request" on public.group_members;
create policy "Leave a group or cancel your request"
  on public.group_members for delete
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Admins remove members" on public.group_members;
create policy "Admins remove members"
  on public.group_members for delete
  to authenticated
  using (
    user_id <> (select auth.uid())
    and (select private.is_group_admin(group_id))
  );

drop policy if exists "Members read group recommendations" on public.group_recommendations;
create policy "Members read group recommendations"
  on public.group_recommendations for select
  to authenticated
  using ((select private.is_approved_member(group_id)));

drop policy if exists "Members recommend a dish to their group" on public.group_recommendations;
create policy "Members recommend a dish to their group"
  on public.group_recommendations for insert
  to authenticated
  with check (
    from_user_id = (select auth.uid())
    and (select private.is_approved_member(group_id))
  );

drop policy if exists "Remove a group recommendation" on public.group_recommendations;
create policy "Remove a group recommendation"
  on public.group_recommendations for delete
  to authenticated
  using (
    from_user_id = (select auth.uid())
    or (select private.is_group_admin(group_id))
  );

revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

grant select, insert, update, delete on public.groups to authenticated, service_role;
grant select, insert, update, delete on public.group_members to authenticated, service_role;
grant select, insert, delete on public.group_recommendations to authenticated, service_role;

revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to supabase_auth_admin;

revoke all on function private.shares_group(uuid, uuid) from public, anon;
grant execute on function private.shares_group(uuid, uuid) to authenticated, service_role;

revoke all on function private.is_group_admin(uuid) from public, anon;
grant execute on function private.is_group_admin(uuid) to authenticated, service_role;

revoke all on function private.is_approved_member(uuid) from public, anon;
grant execute on function private.is_approved_member(uuid) to authenticated, service_role;

revoke all on function private.add_group_creator_as_admin() from public, anon;
grant execute on function private.add_group_creator_as_admin() to authenticated, service_role;

revoke all on function private.guard_group_member() from public, anon;
grant execute on function private.guard_group_member() to authenticated, service_role;

revoke all on function private.freeze_group_owner() from public, anon;
grant execute on function private.freeze_group_owner() to authenticated, service_role;

-- Re-running this file on a database that already has 004–006 must not roll
-- those rules backward. Restore the current helpers and policies when the
-- later objects are present.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'groups'
      and column_name = 'archived_at'
  ) and exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'is_admin'
  ) then
    execute $shares$
      create or replace function private.shares_group(a uuid, b uuid)
      returns boolean
      language sql
      stable
      security definer
      set search_path = ''
      as $fn$
        select a is not null
          and b is not null
          and a <> b
          and (
            a = (select auth.uid())
            or b = (select auth.uid())
          )
          and exists (
            select 1
            from public.group_members mine
            join public.group_members theirs on theirs.group_id = mine.group_id
            join public.groups g on g.id = mine.group_id
            where mine.user_id = (select auth.uid())
              and mine.status = 'approved'
              and theirs.status = 'approved'
              and g.archived_at is null
              and theirs.user_id = case
                when a = (select auth.uid()) then b
                else a
              end
          );
      $fn$;
    $shares$;

    execute 'drop policy if exists "Read groups" on public.groups';
    execute $policy$
      create policy "Read groups"
        on public.groups for select
        to authenticated
        using (
          archived_at is null
          or (select public.is_admin())
          or created_by = (select auth.uid())
          or (select private.is_approved_member(id))
        )
    $policy$;

    execute 'drop policy if exists "Admins edit their group" on public.groups';
    execute $policy$
      create policy "Admins edit their group"
        on public.groups for update
        to authenticated
        using (
          (select private.is_group_admin(id))
          or (select public.is_admin())
        )
        with check (
          (select private.is_group_admin(id))
          or (select public.is_admin())
        )
    $policy$;

    execute 'drop policy if exists "Admins delete their group" on public.groups';
    execute $policy$
      create policy "Admins delete their group"
        on public.groups for delete
        to authenticated
        using (
          (select private.is_group_admin(id))
          or (select public.is_admin())
        )
    $policy$;

    execute 'drop policy if exists "Request to join a group" on public.group_members';
    execute $policy$
      create policy "Request to join a group"
        on public.group_members for insert
        to authenticated
        with check (
          user_id = (select auth.uid())
          and role = 'member'
          and status = 'pending'
          and exists (
            select 1
            from public.groups g
            where g.id = group_id
              and g.archived_at is null
          )
        )
    $policy$;
  end if;

  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'is_admin'
  ) then
    execute 'drop policy if exists "Read memberships you can see" on public.group_members';
    execute $policy$
      create policy "Read memberships you can see"
        on public.group_members for select
        to authenticated
        using (
          user_id = (select auth.uid())
          or (select public.is_admin())
          or exists (
            select 1
            from public.groups g
            where g.id = group_id
              and g.created_by = (select auth.uid())
          )
          or (select private.is_group_admin(group_id))
          or (
            status = 'approved'
            and (select private.is_approved_member(group_id))
          )
        )
    $policy$;
  end if;

  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'handle_taken'
  ) then
    execute 'drop policy if exists "Read profiles" on public.profiles';
    execute $policy$
      create policy "Read profiles"
        on public.profiles for select
        to authenticated
        using (true)
    $policy$;
    execute 'revoke select on public.profiles from anon, authenticated';
    execute 'grant select (id, display_name, handle, avatar_color, avatar_url, created_at, updated_at) on public.profiles to authenticated';
  end if;
end $$;
