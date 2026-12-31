-- Did I Like That?
-- Run this entire file once in the Supabase SQL Editor (New query, paste, Run).
-- It is safe to run again: functions, policies, and triggers are replaced.
-- It does not delete existing rows.
-- Fresh installs get city, state, groups, profile photos, restaurant coordinates,
-- site admins, and group guardrails, plus the row rules below.
-- An existing database can run supabase/migrations/002_city_state_and_groups.sql,
-- then supabase/migrations/003_avatars_and_discover.sql,
-- then supabase/migrations/004_admin_and_group_guardrails.sql,
-- then supabase/migrations/005_friendship_membership_and_restaurant_guards.sql,
-- then supabase/migrations/006_profile_privacy_and_data_guards.sql,
-- then supabase/migrations/007_group_cap_and_profile_grants.sql,
-- then supabase/migrations/008_friend_invites_and_suggestions.sql
-- instead of starting over.

create schema if not exists extensions;

-- pgcrypto and pg_trgm live in extensions. If a previous run installed pg_trgm
-- elsewhere, move it so operator classes stay on one schema.
do $$
declare
  current_schema text;
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto with schema extensions;
  end if;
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

-- Helpers live in a private schema so they are not callable through the public API.
create schema if not exists private;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

create or replace function private.new_invite_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select encode(extensions.gen_random_bytes(18), 'hex');
$$;

-- True when two people have accepted a friendship. Security definer so dish
-- policies can check friendships without tripping over friendship row security.
create or replace function private.are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.friendships f
    where f.status = 'accepted'
      and (
        (f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a)
      )
  );
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  desired text;
  display text;
  color text;
begin
  desired := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'handle', ''), '^@+', ''));
  if desired !~ '^[a-z0-9_]{3,20}$' then
    desired := 'user_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;

  display := btrim(coalesce(new.raw_user_meta_data->>'display_name', ''));
  if display = '' then
    display := initcap(split_part(coalesce(new.email, 'friend'), '@', 1));
  end if;
  if display is null or btrim(display) = '' then
    display := 'New friend';
  end if;
  display := left(display, 40);

  color := coalesce(new.raw_user_meta_data->>'avatar_color', '#9E3F22');
  if color !~ '^#[0-9A-Fa-f]{6}$' then
    color := '#9E3F22';
  end if;

  insert into public.profiles (id, display_name, handle, avatar_color)
  values (new.id, display, desired, color);

  return new;
end;
$$;

-- Signed-in people can read names, handles, colors, and photos. is_admin is not
-- granted to the app. Anonymous clients cannot list profiles; sign-up uses
-- handle_taken() instead. Email lives in auth.users and is never copied here.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  handle text not null,
  avatar_color text not null default '#9E3F22',
  avatar_url text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_handle_format check (handle ~ '^[a-z0-9_]{3,20}$'),
  constraint profiles_handle_unique unique (handle),
  constraint profiles_display_name_length check (char_length(btrim(display_name)) between 1 and 40),
  constraint profiles_avatar_color_format check (avatar_color ~ '^#[0-9A-Fa-f]{6}$'),
  constraint profiles_avatar_url_length check (avatar_url is null or char_length(avatar_url) <= 2048),
  constraint profiles_avatar_url_storage check (
    avatar_url is null
    or avatar_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/'
  )
);

alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists is_admin boolean;
update public.profiles set is_admin = false where is_admin is null;
alter table public.profiles alter column is_admin set default false;
alter table public.profiles alter column is_admin set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_avatar_url_length') then
    alter table public.profiles
      add constraint profiles_avatar_url_length check (avatar_url is null or char_length(avatar_url) <= 2048);
  end if;
end $$;

update public.profiles
set avatar_url = null
where avatar_url is not null
  and avatar_url !~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/';

alter table public.profiles drop constraint if exists profiles_avatar_url_storage;
alter table public.profiles
  add constraint profiles_avatar_url_storage check (
    avatar_url is null
    or avatar_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/'
  );

-- Shared places. Dish logs stay personal; the restaurant record is the page friends gather on.
create table if not exists public.restaurants (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles (id) on delete set null,
  name text not null,
  cuisine text not null default '',
  city text not null default '',
  state text not null default '',
  -- Kept so older rows are not wiped. The app edits city and state instead.
  neighborhood text not null default '',
  notes text not null default '',
  -- Optional. Left empty until a later proximity or partner-offer feature fills them in.
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint restaurants_name_length check (char_length(btrim(name)) between 1 and 80),
  constraint restaurants_cuisine_length check (char_length(cuisine) <= 40),
  constraint restaurants_city_length check (char_length(city) <= 80),
  constraint restaurants_state_length check (char_length(state) <= 40),
  constraint restaurants_neighborhood_length check (char_length(neighborhood) <= 80),
  constraint restaurants_notes_length check (char_length(notes) <= 500),
  constraint restaurants_latitude_range check (latitude is null or (latitude >= -90 and latitude <= 90)),
  constraint restaurants_longitude_range check (longitude is null or (longitude >= -180 and longitude <= 180)),
  constraint restaurants_coords_pair check (
    (latitude is null and longitude is null)
    or (latitude is not null and longitude is not null)
  )
);

-- Upgrade path when restaurants already existed without city and state.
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

alter table public.restaurants add column if not exists latitude double precision;
alter table public.restaurants add column if not exists longitude double precision;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'restaurants_latitude_range') then
    alter table public.restaurants
      add constraint restaurants_latitude_range check (latitude is null or (latitude >= -90 and latitude <= 90));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'restaurants_longitude_range') then
    alter table public.restaurants
      add constraint restaurants_longitude_range check (longitude is null or (longitude >= -180 and longitude <= 180));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'restaurants_coords_pair') then
    alter table public.restaurants
      add constraint restaurants_coords_pair check (
        (latitude is null and longitude is null)
        or (latitude is not null and longitude is not null)
      );
  end if;
end $$;

create table if not exists public.dish_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  dish_name text not null,
  category text not null,
  verdict text not null,
  rating smallint,
  must_order_again boolean not null default false,
  notes text not null default '',
  tried_at date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dish_entries_name_length check (char_length(btrim(dish_name)) between 1 and 80),
  constraint dish_entries_category_check check (category in ('appetizer', 'main', 'side', 'dessert', 'drink')),
  constraint dish_entries_verdict_check check (verdict in ('loved', 'liked', 'skip')),
  constraint dish_entries_rating_check check (rating is null or rating between 1 and 5),
  constraint dish_entries_notes_length check (char_length(notes) <= 500)
);

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendships_status_check check (status in ('pending', 'accepted')),
  constraint friendships_different_users check (requester_id <> addressee_id)
);

-- Personal invite tokens. The token is unguessable; the raw user id is never put
-- in a share link. Lookup goes through lookup_friend_invite() so anonymous
-- visitors can see who invited them without listing profiles.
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

create table if not exists public.recommendations (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references public.profiles (id) on delete cascade,
  to_user_id uuid not null references public.profiles (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  dish_name text not null,
  note text not null default '',
  dish_entry_id uuid references public.dish_entries (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint recommendations_dish_length check (char_length(btrim(dish_name)) between 1 and 80),
  constraint recommendations_note_length check (char_length(note) <= 280),
  constraint recommendations_different_users check (from_user_id <> to_user_id)
);

create table if not exists public.want_to_try (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  dish_name text not null,
  note text not null default '',
  recommendation_id uuid references public.recommendations (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint want_to_try_dish_length check (char_length(btrim(dish_name)) between 1 and 80),
  constraint want_to_try_note_length check (char_length(note) <= 280)
);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles (id) on delete set null,
  name text not null,
  description text not null default '',
  city text not null default '',
  state text not null default '',
  archived_at timestamptz,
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

-- One friendship per pair, no matter who sent the request.
create unique index if not exists friendships_pair_idx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create unique index if not exists want_to_try_unique_dish
  on public.want_to_try (user_id, restaurant_id, lower(dish_name));

-- Lookup indexes for the screens the app actually loads, plus trigram indexes
-- so a later server-side search does not have to scan the whole table.
create index if not exists restaurants_created_by_idx on public.restaurants (created_by);
create index if not exists restaurants_place_lookup_idx
  on public.restaurants (
    lower(btrim(name)),
    lower(btrim(city)),
    lower(btrim(state))
  );

do $$
begin
  if exists (
    select 1
    from public.restaurants
    group by lower(btrim(name)), lower(btrim(city)), lower(btrim(state))
    having count(*) > 1
  ) then
    raise notice 'Skipping restaurants_place_normalized_idx because duplicate name/city/state rows already exist.';
  else
    create unique index if not exists restaurants_place_normalized_idx
      on public.restaurants (
        lower(btrim(name)),
        lower(btrim(city)),
        lower(btrim(state))
      );
  end if;
end $$;
create index if not exists restaurants_name_trgm_idx on public.restaurants using gin (name extensions.gin_trgm_ops);
create index if not exists restaurants_cuisine_idx on public.restaurants (lower(cuisine));
create index if not exists restaurants_state_idx on public.restaurants (lower(state));
create index if not exists restaurants_city_state_idx on public.restaurants (lower(state), lower(city));
create index if not exists restaurants_city_trgm_idx on public.restaurants using gin (city extensions.gin_trgm_ops);
create index if not exists restaurants_coords_idx
  on public.restaurants (latitude, longitude)
  where latitude is not null and longitude is not null;

create index if not exists dish_entries_user_idx on public.dish_entries (user_id);
create index if not exists dish_entries_restaurant_idx on public.dish_entries (restaurant_id);
create index if not exists dish_entries_restaurant_user_idx on public.dish_entries (restaurant_id, user_id);
create index if not exists dish_entries_verdict_idx on public.dish_entries (verdict);
create index if not exists dish_entries_tried_idx on public.dish_entries (tried_at desc);
create index if not exists dish_entries_dish_name_trgm_idx on public.dish_entries using gin (dish_name extensions.gin_trgm_ops);

create index if not exists friendships_requester_idx on public.friendships (requester_id);
create index if not exists friendships_addressee_idx on public.friendships (addressee_id);
create index if not exists dismissed_friend_suggestions_suggested_idx
  on public.dismissed_friend_suggestions (suggested_id);

create index if not exists recommendations_to_idx on public.recommendations (to_user_id, created_at desc);
create index if not exists recommendations_from_idx on public.recommendations (from_user_id, created_at desc);
create index if not exists recommendations_restaurant_idx on public.recommendations (restaurant_id);
create index if not exists recommendations_dish_entry_idx on public.recommendations (dish_entry_id);

create index if not exists want_to_try_user_idx on public.want_to_try (user_id, created_at desc);
create index if not exists want_to_try_restaurant_idx on public.want_to_try (restaurant_id);
create index if not exists want_to_try_recommendation_idx on public.want_to_try (recommendation_id);

create index if not exists groups_created_by_idx on public.groups (created_by);
create index if not exists groups_state_city_idx on public.groups (lower(state), lower(city));
create index if not exists groups_name_trgm_idx on public.groups using gin (name extensions.gin_trgm_ops);
create index if not exists groups_archived_at_idx on public.groups (archived_at);
create index if not exists groups_created_by_active_idx
  on public.groups (created_by)
  where archived_at is null;
create index if not exists profiles_is_admin_idx
  on public.profiles (id)
  where is_admin = true;

alter table public.groups add column if not exists archived_at timestamptz;

with ranked as (
  select
    id,
    row_number() over (
      partition by lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))
      order by created_at, id
    ) as rn
  from public.groups
  where archived_at is null
)
update public.groups as g
set name = left(btrim(g.name), 50) || ' (' || ranked.rn::text || ')'
from ranked
where g.id = ranked.id
  and ranked.rn > 1;

create unique index if not exists groups_active_name_normalized_idx
  on public.groups (lower(regexp_replace(btrim(name), '\s+', ' ', 'g')))
  where archived_at is null;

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

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

drop trigger if exists set_restaurants_updated_at on public.restaurants;
create trigger set_restaurants_updated_at
  before update on public.restaurants
  for each row execute function private.set_updated_at();

drop trigger if exists set_dish_entries_updated_at on public.dish_entries;
create trigger set_dish_entries_updated_at
  before update on public.dish_entries
  for each row execute function private.set_updated_at();

drop trigger if exists set_friendships_updated_at on public.friendships;
create trigger set_friendships_updated_at
  before update on public.friendships
  for each row execute function private.set_updated_at();

drop trigger if exists set_friend_invites_updated_at on public.friend_invites;
create trigger set_friend_invites_updated_at
  before update on public.friend_invites
  for each row execute function private.set_updated_at();

create or replace function private.freeze_friendship_parties()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.requester_id is distinct from old.requester_id
    or new.addressee_id is distinct from old.addressee_id then
    raise exception 'friendship parties cannot change';
  end if;
  return new;
end;
$$;

drop trigger if exists freeze_friendship_parties on public.friendships;
create trigger freeze_friendship_parties
  before update on public.friendships
  for each row execute function private.freeze_friendship_parties();

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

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

create or replace function private.guard_restaurant_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.dish_entries d
    where d.restaurant_id = old.id
      and d.user_id is distinct from old.created_by
  ) or exists (
    select 1
    from public.recommendations r
    where r.restaurant_id = old.id
      and r.from_user_id is distinct from old.created_by
      and r.to_user_id is distinct from old.created_by
  ) or exists (
    select 1
    from public.want_to_try w
    where w.restaurant_id = old.id
      and w.user_id is distinct from old.created_by
  ) or exists (
    select 1
    from public.group_recommendations g
    where g.restaurant_id = old.id
      and g.from_user_id is distinct from old.created_by
  ) then
    raise exception 'Other people still have dishes, recommendations, or saved items at this place';
  end if;
  return old;
end;
$$;

drop trigger if exists guard_restaurant_delete on public.restaurants;
create trigger guard_restaurant_delete
  before delete on public.restaurants
  for each row execute function private.guard_restaurant_delete();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_admin = true
  );
$$;

create or replace function public.handle_taken(p_handle text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where handle = lower(regexp_replace(btrim(coalesce(p_handle, '')), '^@+', ''))
  );
$$;

create or replace function private.user_is_admin(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = target
      and p.is_admin = true
  );
$$;

create or replace function private.protect_profile_admin_flag()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.is_admin is true and (select auth.uid()) is not null then
      new.is_admin := false;
    end if;
    return new;
  end if;

  if new.is_admin is distinct from old.is_admin and (select auth.uid()) is not null then
    raise exception 'Admin access cannot be changed from the app';
  end if;
  return new;
end;
$$;

create or replace function private.enforce_group_creation_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  active_count integer;
begin
  if new.created_by is null then
    return new;
  end if;
  if private.user_is_admin(new.created_by) then
    return new;
  end if;

  if tg_op = 'UPDATE' and (new.archived_at is not null or old.archived_at is null) then
    return new;
  end if;

  select count(*) into active_count
  from public.groups g
  where g.created_by = new.created_by
    and g.archived_at is null
    and (tg_op = 'INSERT' or g.id <> new.id);

  if active_count >= 10 then
    raise exception 'You can keep at most 10 active groups. Archive one before creating another.';
  end if;
  return new;
end;
$$;

create or replace function private.guard_group_archive()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.archived_at is not distinct from old.archived_at then
    return new;
  end if;
  if (select public.is_admin()) then
    return new;
  end if;
  if not exists (
    select 1
    from public.group_members m
    where m.group_id = old.id
      and m.user_id = (select auth.uid())
      and m.role = 'admin'
      and m.status = 'approved'
  ) then
    raise exception 'Only a group admin can archive or restore this group';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_admin_flag on public.profiles;
create trigger protect_profile_admin_flag
  before insert or update on public.profiles
  for each row execute function private.protect_profile_admin_flag();

drop trigger if exists enforce_group_creation_cap on public.groups;
create trigger enforce_group_creation_cap
  before insert or update of archived_at, created_by on public.groups
  for each row execute function private.enforce_group_creation_cap();

drop trigger if exists guard_group_archive on public.groups;
create trigger guard_group_archive
  before update of archived_at on public.groups
  for each row execute function private.guard_group_archive();

alter table public.profiles enable row level security;
alter table public.restaurants enable row level security;
alter table public.dish_entries enable row level security;
alter table public.friendships enable row level security;
alter table public.recommendations enable row level security;
alter table public.want_to_try enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_recommendations enable row level security;
alter table public.friend_invites enable row level security;
alter table public.dismissed_friend_suggestions enable row level security;

drop policy if exists "Read profiles" on public.profiles;
create policy "Read profiles"
  on public.profiles for select
  to authenticated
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
  using (addressee_id = (select auth.uid()) and status = 'pending')
  with check (addressee_id = (select auth.uid()) and status = 'accepted');

drop policy if exists "Cancel decline or unfriend" on public.friendships;
create policy "Cancel decline or unfriend"
  on public.friendships for delete
  to authenticated
  using (requester_id = (select auth.uid()) or addressee_id = (select auth.uid()));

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
    and private.are_friends(from_user_id, to_user_id)
    and (
      dish_entry_id is null
      or exists (
        select 1
        from public.dish_entries d
        where d.id = dish_entry_id
          and d.user_id = (select auth.uid())
      )
    )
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
  using (
    archived_at is null
    or (select public.is_admin())
    or created_by = (select auth.uid())
    or (select private.is_approved_member(id))
  );

drop policy if exists "Create a group" on public.groups;
create policy "Create a group"
  on public.groups for insert
  to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists "Admins edit their group" on public.groups;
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
  );

drop policy if exists "Admins delete their group" on public.groups;
create policy "Admins delete their group"
  on public.groups for delete
  to authenticated
  using (
    (select private.is_group_admin(id))
    or (select public.is_admin())
  );

drop policy if exists "Read memberships you can see" on public.group_members;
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
  );

drop policy if exists "Request to join a group" on public.group_members;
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
    and (
      dish_entry_id is null
      or exists (
        select 1
        from public.dish_entries d
        where d.id = dish_entry_id
          and d.user_id = (select auth.uid())
      )
    )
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

grant usage on schema public to anon, authenticated;

-- Anon holds no privileges on profiles. Authenticated can only read public
-- columns and update the editable ones (never is_admin). Sign-up inserts via
-- handle_new_user() as supabase_auth_admin, not through the anon/auth roles.
revoke all on table public.profiles from anon;
revoke all on table public.profiles from authenticated;
grant select (id, display_name, handle, avatar_color, avatar_url, created_at, updated_at)
  on public.profiles to authenticated;
grant update (display_name, handle, avatar_color, avatar_url) on public.profiles to authenticated;

revoke all on table public.restaurants from anon;
revoke all on table public.dish_entries from anon;
revoke all on table public.friendships from anon;
revoke all on table public.recommendations from anon;
revoke all on table public.want_to_try from anon;
revoke all on table public.groups from anon;
revoke all on table public.group_members from anon;
revoke all on table public.group_recommendations from anon;
revoke all on table public.friend_invites from anon, authenticated;
revoke all on table public.dismissed_friend_suggestions from anon, authenticated;
grant select on table public.friend_invites to authenticated;
grant select on table public.dismissed_friend_suggestions to authenticated;

grant select, insert, update, delete on public.restaurants to authenticated;
grant select, insert, update, delete on public.dish_entries to authenticated;
grant select, insert, delete on public.friendships to authenticated;
revoke update on public.friendships from authenticated;
grant update (status) on public.friendships to authenticated;
grant select, insert, delete on public.recommendations to authenticated;
grant select, insert, delete on public.want_to_try to authenticated;
grant select, insert, update, delete on public.groups to authenticated, service_role;
grant select, insert, update, delete on public.group_members to authenticated, service_role;
grant select, insert, delete on public.group_recommendations to authenticated, service_role;

-- Signup runs as the auth admin and needs the public trigger function.
-- It is not an API endpoint: anon and signed-in users cannot call it.
revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to supabase_auth_admin;

revoke all on function private.set_updated_at() from public, anon;
grant execute on function private.set_updated_at() to authenticated, service_role;

revoke all on function private.are_friends(uuid, uuid) from public, anon;
grant execute on function private.are_friends(uuid, uuid) to authenticated, service_role;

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

revoke all on function private.freeze_friendship_parties() from public, anon;
grant execute on function private.freeze_friendship_parties() to authenticated, service_role;

revoke all on function private.guard_restaurant_delete() from public, anon;
grant execute on function private.guard_restaurant_delete() to authenticated, service_role;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

revoke all on function public.handle_taken(text) from public;
grant execute on function public.handle_taken(text) to anon, authenticated, service_role;

revoke all on function private.user_is_admin(uuid) from public, anon;
grant execute on function private.user_is_admin(uuid) to authenticated, service_role;

revoke all on function private.protect_profile_admin_flag() from public, anon;
grant execute on function private.protect_profile_admin_flag() to authenticated, service_role;

revoke all on function private.enforce_group_creation_cap() from public, anon;
grant execute on function private.enforce_group_creation_cap() to authenticated, service_role;

revoke all on function private.guard_group_archive() from public, anon;
grant execute on function private.guard_group_archive() to authenticated, service_role;

revoke all on function private.new_invite_token() from public, anon, authenticated;
grant execute on function private.new_invite_token() to service_role;

revoke all on function private.ensure_friend_invite() from public, anon;
grant execute on function private.ensure_friend_invite() to authenticated, service_role;

create or replace function public.admin_get_dashboard_metrics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if (select auth.uid()) is null or not (select public.is_admin()) then
    raise exception 'Only a site admin can open this dashboard';
  end if;

  select jsonb_build_object(
    'kpis', jsonb_build_object(
      'total_users', (select count(*) from public.profiles),
      'active_loggers', (select count(distinct user_id) from public.dish_entries),
      'total_restaurants', (select count(*) from public.restaurants),
      'total_dishes', (select count(*) from public.dish_entries),
      'total_recommendations', (
        (select count(*) from public.recommendations)
        + (select count(*) from public.group_recommendations)
      ),
      'total_active_groups', (select count(*) from public.groups where archived_at is null)
    ),
    'top_cities', coalesce((
      select jsonb_agg(row_to_json(city_row)::jsonb)
      from (
        select
          r.city,
          r.state,
          count(distinct r.id) as restaurant_count,
          count(d.id) as dish_count
        from public.restaurants r
        left join public.dish_entries d on d.restaurant_id = r.id
        where btrim(r.city) <> ''
        group by r.city, r.state
        order by count(distinct r.id) desc, count(d.id) desc, r.city
        limit 8
      ) city_row
    ), '[]'::jsonb),
    'top_restaurants', coalesce((
      select jsonb_agg(row_to_json(place_row)::jsonb)
      from (
        select
          r.id,
          r.name,
          r.city,
          r.state,
          count(*) as loved_count
        from public.dish_entries d
        join public.restaurants r on r.id = d.restaurant_id
        where d.verdict = 'loved'
        group by r.id, r.name, r.city, r.state
        order by count(*) desc, r.name
        limit 8
      ) place_row
    ), '[]'::jsonb),
    'top_dishes', coalesce((
      select jsonb_agg(row_to_json(dish_row)::jsonb)
      from (
        select
          d.dish_name,
          r.name as restaurant_name,
          r.id as restaurant_id,
          count(*) as loved_count
        from public.dish_entries d
        join public.restaurants r on r.id = d.restaurant_id
        where d.verdict = 'loved'
        group by d.dish_name, r.name, r.id
        order by count(*) desc, d.dish_name
        limit 8
      ) dish_row
    ), '[]'::jsonb),
    'recent_signups', coalesce((
      select jsonb_agg(row_to_json(signup_row)::jsonb)
      from (
        select
          p.id,
          p.display_name,
          p.handle,
          p.created_at
        from public.profiles p
        order by p.created_at desc
        limit 8
      ) signup_row
    ), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(row_to_json(group_row)::jsonb)
      from (
        select
          g.id,
          g.name,
          g.city,
          g.state,
          g.created_at,
          g.archived_at,
          g.created_by,
          creator.display_name as creator_name,
          creator.handle as creator_handle,
          (
            select count(*)
            from public.group_members m
            where m.group_id = g.id
              and m.status = 'approved'
          ) as member_count,
          (
            select count(*)
            from public.group_members m
            where m.group_id = g.id
              and m.status = 'pending'
          ) as pending_count
        from public.groups g
        left join public.profiles creator on creator.id = g.created_by
        order by g.archived_at nulls first, g.created_at desc
      ) group_row
    ), '[]'::jsonb),
    'group_limit_users', coalesce((
      select jsonb_agg(row_to_json(limit_row)::jsonb)
      from (
        select
          p.id,
          p.display_name,
          p.handle,
          count(g.id) as active_group_count
        from public.profiles p
        join public.groups g on g.created_by = p.id and g.archived_at is null
        where p.is_admin = false
        group by p.id, p.display_name, p.handle
        having count(g.id) >= 9
        order by count(g.id) desc, p.display_name
      ) limit_row
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

create or replace function public.admin_manage_group(
  p_group_id uuid,
  p_action text,
  p_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.groups%rowtype;
  clean_name text;
begin
  if (select auth.uid()) is null or not (select public.is_admin()) then
    raise exception 'Only a site admin can manage groups from this dashboard';
  end if;

  select * into target
  from public.groups
  where id = p_group_id;

  if not found then
    raise exception 'That group is gone.';
  end if;

  if p_action = 'rename' then
    clean_name := btrim(coalesce(p_name, ''));
    if char_length(clean_name) < 1 or char_length(clean_name) > 60 then
      raise exception 'Keep the group name under 60 characters.';
    end if;
    update public.groups
    set name = clean_name
    where id = p_group_id
    returning * into target;
  elsif p_action = 'archive' then
    update public.groups
    set archived_at = coalesce(archived_at, now())
    where id = p_group_id
    returning * into target;
  elsif p_action = 'unarchive' then
    update public.groups
    set archived_at = null
    where id = p_group_id
    returning * into target;
  elsif p_action = 'delete' then
    delete from public.groups
    where id = p_group_id;
    return jsonb_build_object('id', p_group_id, 'deleted', true);
  else
    raise exception 'Pick rename, archive, unarchive, or delete.';
  end if;

  return jsonb_build_object(
    'id', target.id,
    'name', target.name,
    'archived_at', target.archived_at,
    'deleted', false
  );
end;
$$;

revoke all on function public.admin_get_dashboard_metrics() from public, anon;
grant execute on function public.admin_get_dashboard_metrics() to authenticated, service_role;

revoke all on function public.admin_manage_group(uuid, text, text) from public, anon;
grant execute on function public.admin_manage_group(uuid, text, text) to authenticated, service_role;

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

-- After this file runs, grant the first site admin in the SQL editor:
-- update public.profiles set is_admin = true where handle = 'your_handle';

-- Profile photos live in a public bucket. Anyone with the URL can view a photo.
-- Uploads still require a signed-in user writing into their own user-id folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public read avatars" on storage.objects;
create policy "Public read avatars"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'avatars');

drop policy if exists "Users upload own avatar" on storage.objects;
create policy "Users upload own avatar"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users update own avatar" on storage.objects;
create policy "Users update own avatar"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users delete own avatar" on storage.objects;
create policy "Users delete own avatar"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
