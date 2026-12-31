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
-- then supabase/migrations/008_friend_invites_and_suggestions.sql,
-- then supabase/migrations/009_ranks_rewards_and_notifications.sql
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
  points integer not null default 0,
  rank text,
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
  matched_recommendation_id uuid,
  matched_group_recommendation_id uuid,
  recommender_id uuid,
  thanked_at timestamptz,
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

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'dish_entries_matched_recommendation_id_fkey') then
    alter table public.dish_entries
      add constraint dish_entries_matched_recommendation_id_fkey
      foreign key (matched_recommendation_id) references public.recommendations (id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'dish_entries_matched_group_recommendation_id_fkey') then
    alter table public.dish_entries
      add constraint dish_entries_matched_group_recommendation_id_fkey
      foreign key (matched_group_recommendation_id) references public.group_recommendations (id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'dish_entries_recommender_id_fkey') then
    alter table public.dish_entries
      add constraint dish_entries_recommender_id_fkey
      foreign key (recommender_id) references public.profiles (id) on delete set null;
  end if;
end $$;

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
grant select (id, display_name, handle, avatar_color, avatar_url, created_at, updated_at, points, rank)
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
  avatar_url text,
  rank text,
  points integer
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
  select p.id, p.display_name, p.handle, p.avatar_color, p.avatar_url, p.rank, p.points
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
  rank text,
  points integer,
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
    p.rank,
    p.points,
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

-- Ranks, contribution points, recommendation thank-yous, and in-app notifications.
-- Fresh installs get this from schema.sql. Existing databases run migrations/009 instead.

create schema if not exists private;

create table if not exists private.reward_settings (
  id integer primary key default 1 check (id = 1),
  dish_log integer not null default 8,
  dish_note_bonus integer not null default 4,
  dish_note_min_length integer not null default 20,
  restaurant_add integer not null default 6,
  restaurant_first_bonus integer not null default 10,
  restaurant_note_bonus integer not null default 2,
  restaurant_note_min_length integer not null default 20,
  rec_send integer not null default 2,
  rec_tried_loved_recommender integer not null default 35,
  rec_tried_liked_recommender integer not null default 20,
  rec_tried_skip_recommender integer not null default 5,
  rec_tried_loved_friend integer not null default 15,
  rec_tried_liked_friend integer not null default 8,
  rec_tried_skip_friend integer not null default 3,
  thank_you_recommender integer not null default 3,
  thank_you_friend integer not null default 1,
  daily_dish_cap integer not null default 40,
  daily_restaurant_cap integer not null default 18,
  daily_rec_send_cap integer not null default 10,
  dish_diminishing_after integer not null default 3
);

insert into private.reward_settings (id) values (1)
on conflict (id) do nothing;

create table if not exists private.rank_thresholds (
  rank text primary key,
  min_points integer not null,
  constraint rank_thresholds_rank_check check (rank in ('Taster', 'Regular', 'Foodie', 'Connoisseur', 'Critic', 'DILT Legend'))
);

insert into private.rank_thresholds (rank, min_points) values
  ('Taster', 40),
  ('Regular', 120),
  ('Foodie', 280),
  ('Connoisseur', 500),
  ('Critic', 750),
  ('DILT Legend', 1000)
on conflict (rank) do update set min_points = excluded.min_points;

alter table public.profiles add column if not exists points integer;
alter table public.profiles add column if not exists rank text;
update public.profiles set points = 0 where points is null;
alter table public.profiles alter column points set default 0;
alter table public.profiles alter column rank set default null;
alter table public.profiles alter column points set not null;
alter table public.profiles alter column rank drop not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_points_nonnegative') then
    alter table public.profiles add constraint profiles_points_nonnegative check (points >= 0);
  end if;
  alter table public.profiles drop constraint if exists profiles_rank_check;
  alter table public.profiles
    add constraint profiles_rank_check check (
      rank is null or rank in ('Taster', 'Regular', 'Foodie', 'Connoisseur', 'Critic', 'DILT Legend')
    );
end $$;

alter table public.dish_entries add column if not exists matched_recommendation_id uuid references public.recommendations (id) on delete set null;
alter table public.dish_entries add column if not exists matched_group_recommendation_id uuid references public.group_recommendations (id) on delete set null;
alter table public.dish_entries add column if not exists recommender_id uuid references public.profiles (id) on delete set null;
alter table public.dish_entries add column if not exists thanked_at timestamptz;

create table if not exists public.point_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null,
  reason text not null,
  source_type text not null,
  source_id uuid,
  awarded_on date not null default ((timezone('utc', now()))::date),
  created_at timestamptz not null default now(),
  constraint point_ledger_reason_check check (reason in (
    'dish_log', 'dish_note', 'restaurant_add', 'rec_send', 'rec_tried', 'thank_you', 'reversal'
  )),
  constraint point_ledger_source_type_check check (source_type in (
    'dish', 'restaurant', 'recommendation', 'group_recommendation', 'thank_you'
  ))
);

create unique index if not exists point_ledger_award_unique
  on public.point_ledger (user_id, reason, source_type, source_id)
  where reason <> 'reversal' and source_id is not null;

create index if not exists point_ledger_user_day_idx
  on public.point_ledger (user_id, awarded_on, reason);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  actor_id uuid references public.profiles (id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_kind_check check (kind in (
    'rec_tried', 'kudos', 'rank_up', 'friend_accepted', 'invite_accepted', 'group_join_accepted'
  )),
  constraint notifications_title_length check (char_length(btrim(title)) between 1 and 140),
  constraint notifications_body_length check (char_length(body) <= 280)
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null;
create index if not exists dish_entries_matched_recommendation_idx
  on public.dish_entries (matched_recommendation_id);
create index if not exists dish_entries_matched_group_recommendation_idx
  on public.dish_entries (matched_group_recommendation_id);

create or replace function private.reward_settings_row()
returns private.reward_settings
language sql
stable
security definer
set search_path = ''
as $$
  select * from private.reward_settings where id = 1;
$$;

create or replace function private.rank_for_points(p_points integer)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select t.rank
  from private.rank_thresholds t
  where t.min_points <= greatest(coalesce(p_points, 0), 0)
  order by t.min_points desc
  limit 1;
$$;

create or replace function private.refresh_profile_points(p_user_id uuid, p_notify boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  total integer;
  next_rank text;
  previous_rank text;
  display text;
begin
  if p_user_id is null then
    return;
  end if;

  select coalesce(sum(l.amount), 0) into total
  from public.point_ledger l
  where l.user_id = p_user_id;

  if total < 0 then
    total := 0;
  end if;

  next_rank := private.rank_for_points(total);

  select p.rank, p.display_name into previous_rank, display
  from public.profiles p
  where p.id = p_user_id;

  update public.profiles
  set points = total,
      rank = next_rank
  where id = p_user_id;

  if p_notify
     and next_rank is not null
     and previous_rank is distinct from next_rank
     and (
       previous_rank is null
       or (
         select t.min_points from private.rank_thresholds t where t.rank = next_rank
       ) > (
         select t.min_points from private.rank_thresholds t where t.rank = previous_rank
       )
     ) then
    insert into public.notifications (user_id, kind, title, body, payload)
    values (
      p_user_id,
      'rank_up',
      'You reached ' || next_rank,
      'Keep logging dishes and recommending the ones worth repeating.',
      jsonb_build_object('rank', next_rank, 'points', total)
    );
  end if;
end;
$$;

create or replace function private.award_points(
  p_user_id uuid,
  p_amount integer,
  p_reason text,
  p_source_type text,
  p_source_id uuid,
  p_awarded_on date,
  p_notify boolean default true
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted integer := 0;
begin
  if p_user_id is null or p_amount is null or p_amount = 0 then
    return 0;
  end if;

  insert into public.point_ledger (user_id, amount, reason, source_type, source_id, awarded_on)
  values (p_user_id, p_amount, p_reason, p_source_type, p_source_id, coalesce(p_awarded_on, (timezone('utc', now()))::date))
  on conflict (user_id, reason, source_type, source_id)
    where reason <> 'reversal' and source_id is not null
  do nothing;

  get diagnostics inserted = row_count;
  if inserted > 0 then
    perform private.refresh_profile_points(p_user_id, p_notify);
  end if;
  return inserted;
end;
$$;

create or replace function private.reverse_source_points(
  p_source_type text,
  p_source_id uuid,
  p_notify boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec record;
begin
  if p_source_id is null then
    return;
  end if;

  for rec in
    select l.user_id, sum(l.amount) as amount
    from public.point_ledger l
    where l.source_type = p_source_type
      and l.source_id = p_source_id
      and l.reason <> 'reversal'
    group by l.user_id
  loop
    if rec.amount <> 0 and not exists (
      select 1
      from public.point_ledger x
      where x.user_id = rec.user_id
        and x.reason = 'reversal'
        and x.source_type = p_source_type
        and x.source_id = p_source_id
    ) then
      insert into public.point_ledger (user_id, amount, reason, source_type, source_id, awarded_on)
      values (
        rec.user_id,
        -rec.amount,
        'reversal',
        p_source_type,
        p_source_id,
        (timezone('utc', now()))::date
      );
      perform private.refresh_profile_points(rec.user_id, p_notify);
    end if;
  end loop;
end;
$$;

create or replace function private.day_points(p_user_id uuid, p_reason text, p_day date)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.amount), 0)::integer
  from public.point_ledger l
  where l.user_id = p_user_id
    and l.reason = p_reason
    and l.awarded_on = p_day
    and l.amount > 0;
$$;

create or replace function private.dishes_logged_on(p_user_id uuid, p_day date)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.point_ledger l
  where l.user_id = p_user_id
    and l.reason = 'dish_log'
    and l.awarded_on = p_day
    and l.amount > 0;
$$;

create or replace function private.notify_user(
  p_user_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_actor_id uuid,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return;
  end if;
  insert into public.notifications (user_id, kind, title, body, actor_id, payload)
  values (p_user_id, p_kind, left(p_title, 140), left(coalesce(p_body, ''), 280), p_actor_id, coalesce(p_payload, '{}'::jsonb));
end;
$$;

create or replace function private.find_clear_recommendation(
  p_user_id uuid,
  p_restaurant_id uuid,
  p_dish_name text
)
returns table (
  kind text,
  recommendation_id uuid,
  recommender_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  with candidates as (
    select
      'direct'::text as kind,
      r.id as recommendation_id,
      r.from_user_id as recommender_id,
      r.created_at
    from public.recommendations r
    where r.to_user_id = p_user_id
      and r.restaurant_id = p_restaurant_id
      and lower(btrim(r.dish_name)) = lower(btrim(p_dish_name))
      and r.from_user_id <> p_user_id
    union all
    select
      'group'::text,
      g.id,
      g.from_user_id,
      g.created_at
    from public.group_recommendations g
    join public.group_members m
      on m.group_id = g.group_id
     and m.user_id = p_user_id
     and m.status = 'approved'
    join public.groups grp on grp.id = g.group_id
    where g.restaurant_id = p_restaurant_id
      and lower(btrim(g.dish_name)) = lower(btrim(p_dish_name))
      and g.from_user_id <> p_user_id
      and grp.archived_at is null
  )
  select c.kind, c.recommendation_id, c.recommender_id
  from candidates c
  order by c.created_at desc, c.recommendation_id
  limit 1;
$$;

create or replace function private.apply_recommendation_match(
  p_dish public.dish_entries,
  p_kind text,
  p_recommendation_id uuid,
  p_recommender_id uuid,
  p_notify boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  awards record;
  friend_name text;
  verb text;
  awarded_on date := (timezone('utc', p_dish.created_at))::date;
begin
  if p_dish.recommender_id is not null then
    return;
  end if;
  if p_recommender_id is null or p_recommender_id = p_dish.user_id then
    return;
  end if;

  settings := private.reward_settings_row();
  awards := case p_dish.verdict
    when 'loved' then (settings.rec_tried_loved_recommender, settings.rec_tried_loved_friend)
    when 'liked' then (settings.rec_tried_liked_recommender, settings.rec_tried_liked_friend)
    else (settings.rec_tried_skip_recommender, settings.rec_tried_skip_friend)
  end;

  update public.dish_entries
  set matched_recommendation_id = case when p_kind = 'direct' then p_recommendation_id else null end,
      matched_group_recommendation_id = case when p_kind = 'group' then p_recommendation_id else null end,
      recommender_id = p_recommender_id
  where id = p_dish.id
    and recommender_id is null;

  perform private.award_points(
    p_recommender_id,
    awards.recommender,
    'rec_tried',
    'dish',
    p_dish.id,
    awarded_on,
    p_notify
  );
  perform private.award_points(
    p_dish.user_id,
    awards.friend,
    'rec_tried',
    'dish',
    p_dish.id,
    awarded_on,
    p_notify
  );

  if p_notify then
    select p.display_name into friend_name from public.profiles p where p.id = p_dish.user_id;
    verb := case p_dish.verdict
      when 'loved' then 'loved it'
      when 'liked' then 'liked it'
      else 'tried it'
    end;
    perform private.notify_user(
      p_recommender_id,
      'rec_tried',
      coalesce(friend_name, 'A friend') || ' tried your ' || p_dish.dish_name || ' and ' || verb,
      '',
      p_dish.user_id,
      jsonb_build_object(
        'dish_entry_id', p_dish.id,
        'restaurant_id', p_dish.restaurant_id,
        'dish_name', p_dish.dish_name,
        'verdict', p_dish.verdict
      )
    );
  end if;
end;
$$;

create or replace function private.award_dish_log(p_dish public.dish_entries, p_notify boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  awarded_on date := (timezone('utc', p_dish.created_at))::date;
  amount integer;
  already integer;
  logged integer;
  match record;
begin
  settings := private.reward_settings_row();
  amount := settings.dish_log;
  if char_length(btrim(coalesce(p_dish.notes, ''))) >= settings.dish_note_min_length then
    amount := amount + settings.dish_note_bonus;
  end if;

  logged := private.dishes_logged_on(p_dish.user_id, awarded_on);
  if logged >= settings.dish_diminishing_after then
    amount := amount / 2;
  end if;

  already := private.day_points(p_dish.user_id, 'dish_log', awarded_on)
    + private.day_points(p_dish.user_id, 'dish_note', awarded_on);
  amount := least(amount, greatest(settings.daily_dish_cap - already, 0));

  perform private.award_points(p_dish.user_id, amount, 'dish_log', 'dish', p_dish.id, awarded_on, p_notify);

  select * into match
  from private.find_clear_recommendation(p_dish.user_id, p_dish.restaurant_id, p_dish.dish_name);

  if match.recommendation_id is not null then
    perform private.apply_recommendation_match(p_dish, match.kind, match.recommendation_id, match.recommender_id, p_notify);
  end if;
end;
$$;

create or replace function private.award_restaurant_add(p_restaurant public.restaurants, p_notify boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  awarded_on date := (timezone('utc', p_restaurant.created_at))::date;
  amount integer;
  already integer;
  first_in_dilt boolean;
begin
  if p_restaurant.created_by is null then
    return;
  end if;

  settings := private.reward_settings_row();
  amount := settings.restaurant_add;

  select not exists (
    select 1
    from public.restaurants r
    where r.id <> p_restaurant.id
      and lower(btrim(r.name)) = lower(btrim(p_restaurant.name))
      and lower(btrim(r.city)) = lower(btrim(p_restaurant.city))
      and lower(btrim(r.state)) = lower(btrim(p_restaurant.state))
      and r.created_at < p_restaurant.created_at
  ) into first_in_dilt;

  if first_in_dilt then
    amount := amount + settings.restaurant_first_bonus;
  end if;
  if char_length(btrim(coalesce(p_restaurant.notes, ''))) >= settings.restaurant_note_min_length then
    amount := amount + settings.restaurant_note_bonus;
  end if;

  already := private.day_points(p_restaurant.created_by, 'restaurant_add', awarded_on);
  amount := least(amount, greatest(settings.daily_restaurant_cap - already, 0));
  perform private.award_points(
    p_restaurant.created_by,
    amount,
    'restaurant_add',
    'restaurant',
    p_restaurant.id,
    awarded_on,
    p_notify
  );
end;
$$;

create or replace function private.award_rec_send(
  p_user_id uuid,
  p_source_type text,
  p_source_id uuid,
  p_dish_entry_id uuid,
  p_created_at timestamptz,
  p_notify boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  awarded_on date := (timezone('utc', p_created_at))::date;
  amount integer;
  already integer;
begin
  if p_dish_entry_id is null then
    return;
  end if;
  settings := private.reward_settings_row();
  already := private.day_points(p_user_id, 'rec_send', awarded_on);
  amount := least(settings.rec_send, greatest(settings.daily_rec_send_cap - already, 0));
  perform private.award_points(p_user_id, amount, 'rec_send', p_source_type, p_source_id, awarded_on, p_notify);
end;
$$;

create or replace function private.on_dish_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_dish_log(new, true);
  return new;
end;
$$;

create or replace function private.refresh_rec_tried_points(p_dish public.dish_entries, p_notify boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  recommender_points integer;
  friend_points integer;
  rec record;
begin
  if p_dish.recommender_id is null then
    return;
  end if;

  settings := private.reward_settings_row();
  if p_dish.verdict = 'loved' then
    recommender_points := settings.rec_tried_loved_recommender;
    friend_points := settings.rec_tried_loved_friend;
  elsif p_dish.verdict = 'liked' then
    recommender_points := settings.rec_tried_liked_recommender;
    friend_points := settings.rec_tried_liked_friend;
  else
    recommender_points := settings.rec_tried_skip_recommender;
    friend_points := settings.rec_tried_skip_friend;
  end if;

  for rec in
    select l.id, l.user_id
    from public.point_ledger l
    where l.reason = 'rec_tried'
      and l.source_type = 'dish'
      and l.source_id = p_dish.id
  loop
    update public.point_ledger
    set amount = case when rec.user_id = p_dish.recommender_id then recommender_points else friend_points end
    where id = rec.id;
    perform private.refresh_profile_points(rec.user_id, p_notify);
  end loop;
end;
$$;

create or replace function private.on_dish_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  match_row public.dish_entries%rowtype;
begin
  if new.notes is distinct from old.notes
     and char_length(btrim(coalesce(old.notes, ''))) < (private.reward_settings_row()).dish_note_min_length
     and char_length(btrim(coalesce(new.notes, ''))) >= (private.reward_settings_row()).dish_note_min_length then
    settings := private.reward_settings_row();
    perform private.award_points(
      new.user_id,
      least(
        settings.dish_note_bonus,
        greatest(
          settings.daily_dish_cap
            - private.day_points(new.user_id, 'dish_log', (timezone('utc', now()))::date)
            - private.day_points(new.user_id, 'dish_note', (timezone('utc', now()))::date),
          0
        )
      ),
      'dish_note',
      'dish',
      new.id,
      (timezone('utc', now()))::date,
      true
    );
  end if;

  if new.verdict is distinct from old.verdict and new.recommender_id is not null then
    perform private.refresh_rec_tried_points(new, true);
  end if;

  select * into match_row from public.dish_entries where id = new.id;
  return new;
end;
$$;

create or replace function private.on_dish_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.reverse_source_points('dish', old.id, true);
  perform private.reverse_source_points('thank_you', old.id, true);
  return old;
end;
$$;

create or replace function private.guard_dish_reward_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.matched_recommendation_id := null;
    new.matched_group_recommendation_id := null;
    new.recommender_id := null;
    new.thanked_at := null;
    return new;
  end if;

  if current_setting('dilt.internal_rewards', true) is distinct from '1' then
    new.matched_recommendation_id := old.matched_recommendation_id;
    new.matched_group_recommendation_id := old.matched_group_recommendation_id;
    new.recommender_id := old.recommender_id;
    new.thanked_at := old.thanked_at;
  end if;
  return new;
end;
$$;

create or replace function private.on_restaurant_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_restaurant_add(new, true);
  return new;
end;
$$;

create or replace function private.on_restaurant_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.reverse_source_points('restaurant', old.id, true);
  return old;
end;
$$;

create or replace function private.on_recommendation_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_rec_send(new.from_user_id, 'recommendation', new.id, new.dish_entry_id, new.created_at, true);
  return new;
end;
$$;

create or replace function private.on_group_recommendation_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_rec_send(new.from_user_id, 'group_recommendation', new.id, new.dish_entry_id, new.created_at, true);
  return new;
end;
$$;

create or replace function private.on_friendship_accepted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_name text;
begin
  if new.status = 'accepted' and old.status = 'pending' then
    select p.display_name into actor_name from public.profiles p where p.id = new.addressee_id;
    perform private.notify_user(
      new.requester_id,
      'friend_accepted',
      coalesce(actor_name, 'A friend') || ' accepted your friend request',
      '',
      new.addressee_id,
      jsonb_build_object('friendship_id', new.id)
    );
  end if;
  return new;
end;
$$;

create or replace function private.on_group_member_approved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  group_name text;
begin
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    if new.role = 'admin' and tg_op = 'INSERT' then
      return new;
    end if;
    select g.name into group_name from public.groups g where g.id = new.group_id;
    perform private.notify_user(
      new.user_id,
      'group_join_accepted',
      'You joined ' || coalesce(group_name, 'a group'),
      '',
      null,
      jsonb_build_object('group_id', new.group_id)
    );
  end if;
  return new;
end;
$$;

-- Internal reward writes set this flag so clients cannot stamp match columns themselves.
create or replace function private.mark_internal_rewards()
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform set_config('dilt.internal_rewards', '1', true);
end;
$$;

create or replace function private.apply_recommendation_match(
  p_dish public.dish_entries,
  p_kind text,
  p_recommendation_id uuid,
  p_recommender_id uuid,
  p_notify boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings private.reward_settings;
  recommender_points integer;
  friend_points integer;
  friend_name text;
  verb text;
  awarded_on date := (timezone('utc', p_dish.created_at))::date;
begin
  if p_dish.recommender_id is not null then
    return;
  end if;
  if p_recommender_id is null or p_recommender_id = p_dish.user_id then
    return;
  end if;

  settings := private.reward_settings_row();
  if p_dish.verdict = 'loved' then
    recommender_points := settings.rec_tried_loved_recommender;
    friend_points := settings.rec_tried_loved_friend;
  elsif p_dish.verdict = 'liked' then
    recommender_points := settings.rec_tried_liked_recommender;
    friend_points := settings.rec_tried_liked_friend;
  else
    recommender_points := settings.rec_tried_skip_recommender;
    friend_points := settings.rec_tried_skip_friend;
  end if;

  perform private.mark_internal_rewards();

  update public.dish_entries
  set matched_recommendation_id = case when p_kind = 'direct' then p_recommendation_id else null end,
      matched_group_recommendation_id = case when p_kind = 'group' then p_recommendation_id else null end,
      recommender_id = p_recommender_id
  where id = p_dish.id
    and recommender_id is null;

  perform private.award_points(p_recommender_id, recommender_points, 'rec_tried', 'dish', p_dish.id, awarded_on, p_notify);
  perform private.award_points(p_dish.user_id, friend_points, 'rec_tried', 'dish', p_dish.id, awarded_on, p_notify);

  if p_notify then
    select p.display_name into friend_name from public.profiles p where p.id = p_dish.user_id;
    verb := case p_dish.verdict
      when 'loved' then 'loved it'
      when 'liked' then 'liked it'
      else 'tried it'
    end;
    perform private.notify_user(
      p_recommender_id,
      'rec_tried',
      coalesce(friend_name, 'A friend') || ' tried your ' || p_dish.dish_name || ' and ' || verb,
      '',
      p_dish.user_id,
      jsonb_build_object(
        'dish_entry_id', p_dish.id,
        'restaurant_id', p_dish.restaurant_id,
        'dish_name', p_dish.dish_name,
        'verdict', p_dish.verdict
      )
    );
  end if;
end;
$$;

drop trigger if exists guard_dish_reward_columns on public.dish_entries;
create trigger guard_dish_reward_columns
  before insert or update on public.dish_entries
  for each row execute function private.guard_dish_reward_columns();

drop trigger if exists on_dish_insert_rewards on public.dish_entries;
create trigger on_dish_insert_rewards
  after insert on public.dish_entries
  for each row execute function private.on_dish_insert();

drop trigger if exists on_dish_update_rewards on public.dish_entries;
create trigger on_dish_update_rewards
  after update on public.dish_entries
  for each row execute function private.on_dish_update();

drop trigger if exists on_dish_delete_rewards on public.dish_entries;
create trigger on_dish_delete_rewards
  after delete on public.dish_entries
  for each row execute function private.on_dish_delete();

drop trigger if exists on_restaurant_insert_rewards on public.restaurants;
create trigger on_restaurant_insert_rewards
  after insert on public.restaurants
  for each row execute function private.on_restaurant_insert();

drop trigger if exists on_restaurant_delete_rewards on public.restaurants;
create trigger on_restaurant_delete_rewards
  after delete on public.restaurants
  for each row execute function private.on_restaurant_delete();

drop trigger if exists on_recommendation_insert_rewards on public.recommendations;
create trigger on_recommendation_insert_rewards
  after insert on public.recommendations
  for each row execute function private.on_recommendation_insert();

drop trigger if exists on_group_recommendation_insert_rewards on public.group_recommendations;
create trigger on_group_recommendation_insert_rewards
  after insert on public.group_recommendations
  for each row execute function private.on_group_recommendation_insert();

drop trigger if exists on_friendship_accepted_notify on public.friendships;
create trigger on_friendship_accepted_notify
  after update on public.friendships
  for each row execute function private.on_friendship_accepted();

drop trigger if exists on_group_member_approved_notify on public.group_members;
create trigger on_group_member_approved_notify
  after insert or update on public.group_members
  for each row execute function private.on_group_member_approved();

create or replace function public.link_dish_recommendation(
  p_dish_id uuid,
  p_kind text,
  p_recommendation_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  dish public.dish_entries%rowtype;
  recommender uuid;
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  select * into dish from public.dish_entries d where d.id = p_dish_id and d.user_id = me;
  if not found then
    raise exception 'You can only link a dish you logged.';
  end if;
  if dish.recommender_id is not null then
    raise exception 'This dish is already linked to a recommendation.';
  end if;

  if p_kind = 'direct' then
    select r.from_user_id into recommender
    from public.recommendations r
    where r.id = p_recommendation_id
      and r.to_user_id = me
      and r.restaurant_id = dish.restaurant_id;
  elsif p_kind = 'group' then
    select g.from_user_id into recommender
    from public.group_recommendations g
    join public.group_members m
      on m.group_id = g.group_id
     and m.user_id = me
     and m.status = 'approved'
    where g.id = p_recommendation_id
      and g.restaurant_id = dish.restaurant_id;
  else
    raise exception 'Pick a friend or group recommendation.';
  end if;

  if recommender is null then
    raise exception 'That recommendation does not match this dish’s restaurant.';
  end if;

  perform private.apply_recommendation_match(dish, p_kind, p_recommendation_id, recommender, true);
end;
$$;

create or replace function public.thank_recommender(p_dish_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  dish public.dish_entries%rowtype;
  settings private.reward_settings;
  friend_name text;
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  select * into dish from public.dish_entries d where d.id = p_dish_id and d.user_id = me;
  if not found then
    raise exception 'You can only thank someone for a dish you logged.';
  end if;
  if dish.recommender_id is null then
    raise exception 'This dish is not linked to a recommendation.';
  end if;
  if dish.thanked_at is not null then
    return;
  end if;

  settings := private.reward_settings_row();
  perform private.mark_internal_rewards();
  update public.dish_entries
  set thanked_at = pg_catalog.now()
  where id = dish.id
    and user_id = me
    and thanked_at is null;

  perform private.award_points(dish.recommender_id, settings.thank_you_recommender, 'thank_you', 'thank_you', dish.id, (timezone('utc', now()))::date, true);
  perform private.award_points(me, settings.thank_you_friend, 'thank_you', 'thank_you', dish.id, (timezone('utc', now()))::date, true);

  select p.display_name into friend_name from public.profiles p where p.id = me;
  perform private.notify_user(
    dish.recommender_id,
    'kudos',
    coalesce(friend_name, 'A friend') || ' thanked you for ' || dish.dish_name,
    '',
    me,
    jsonb_build_object('dish_entry_id', dish.id, 'restaurant_id', dish.restaurant_id, 'dish_name', dish.dish_name)
  );
end;
$$;

create or replace function public.mark_notification_read(p_id uuid)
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
  update public.notifications
  set read_at = coalesce(read_at, pg_catalog.now())
  where id = p_id
    and user_id = me;
end;
$$;

create or replace function public.mark_all_notifications_read()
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
  update public.notifications
  set read_at = pg_catalog.now()
  where user_id = me
    and read_at is null;
end;
$$;

create or replace function public.friends_monthly_explorers()
returns table (
  user_id uuid,
  display_name text,
  handle text,
  avatar_color text,
  avatar_url text,
  rank text,
  points integer,
  new_spots integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  month_start date := date_trunc('month', timezone('utc', now()))::date;
begin
  if me is null then
    raise exception 'Please sign in again.';
  end if;

  return query
  with circle as (
    select me as id
    union
    select case when f.requester_id = me then f.addressee_id else f.requester_id end
    from public.friendships f
    where f.status = 'accepted'
      and (f.requester_id = me or f.addressee_id = me)
  ),
  first_logs as (
    select d.user_id, d.restaurant_id, min(d.created_at) as first_at
    from public.dish_entries d
    join circle c on c.id = d.user_id
    group by d.user_id, d.restaurant_id
  )
  select
    p.id,
    p.display_name,
    p.handle,
    p.avatar_color,
    p.avatar_url,
    p.rank,
    p.points,
    count(fl.restaurant_id) filter (
      where fl.first_at is not null
        and (timezone('utc', fl.first_at))::date >= month_start
    )::integer as new_spots
  from circle c
  join public.profiles p on p.id = c.id
  left join first_logs fl on fl.user_id = p.id
  group by p.id, p.display_name, p.handle, p.avatar_color, p.avatar_url, p.rank, p.points
  order by new_spots desc, p.display_name, p.handle;
end;
$$;

create or replace function private.backfill_rewards()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  restaurant public.restaurants%rowtype;
  dish public.dish_entries%rowtype;
  rec public.recommendations%rowtype;
  grec public.group_recommendations%rowtype;
begin
  perform private.mark_internal_rewards();

  delete from public.point_ledger;
  update public.profiles set points = 0, rank = null;
  update public.dish_entries
  set matched_recommendation_id = null,
      matched_group_recommendation_id = null,
      recommender_id = null,
      thanked_at = null;

  for restaurant in
    select * from public.restaurants order by created_at, id
  loop
    perform private.award_restaurant_add(restaurant, false);
  end loop;

  for dish in
    select * from public.dish_entries order by created_at, id
  loop
    perform private.award_dish_log(dish, false);
  end loop;

  for rec in
    select * from public.recommendations order by created_at, id
  loop
    perform private.award_rec_send(rec.from_user_id, 'recommendation', rec.id, rec.dish_entry_id, rec.created_at, false);
  end loop;

  for grec in
    select * from public.group_recommendations order by created_at, id
  loop
    perform private.award_rec_send(grec.from_user_id, 'group_recommendation', grec.id, grec.dish_entry_id, grec.created_at, false);
  end loop;
end;
$$;

alter table public.point_ledger enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Read your point ledger" on public.point_ledger;
create policy "Read your point ledger"
  on public.point_ledger for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Read your notifications" on public.notifications;
create policy "Read your notifications"
  on public.notifications for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Mark your notifications read" on public.notifications;
create policy "Mark your notifications read"
  on public.notifications for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on table public.point_ledger from anon, authenticated;
revoke all on table public.notifications from anon, authenticated;
grant select on table public.point_ledger to authenticated;
grant select on table public.notifications to authenticated;
revoke update on table public.notifications from authenticated;
grant update (read_at) on table public.notifications to authenticated;

revoke all on table public.profiles from anon;
revoke all on table public.profiles from authenticated;
grant select (id, display_name, handle, avatar_color, avatar_url, created_at, updated_at, points, rank)
  on public.profiles to authenticated;
grant update (display_name, handle, avatar_color, avatar_url) on public.profiles to authenticated;

-- Keep invite lookup and suggestions returning public profile fields, now including rank and points.
-- Postgres cannot change a function's OUT columns with CREATE OR REPLACE, so drop first.
drop function if exists public.lookup_friend_invite(text);
create or replace function public.lookup_friend_invite(p_token text)
returns table (
  id uuid,
  display_name text,
  handle text,
  avatar_color text,
  avatar_url text,
  rank text,
  points integer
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
  select p.id, p.display_name, p.handle, p.avatar_color, p.avatar_url, p.rank, p.points
  from public.friend_invites i
  join public.profiles p on p.id = i.user_id
  where i.token = clean;
end;
$$;

drop function if exists public.people_you_may_know();
create or replace function public.people_you_may_know()
returns table (
  id uuid,
  display_name text,
  handle text,
  avatar_color text,
  avatar_url text,
  rank text,
  points integer,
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
    p.rank,
    p.points,
    r.mutual_count
  from ranked r
  join public.profiles p on p.id = r.candidate_id
  order by r.mutual_count desc, p.display_name, p.handle
  limit 24;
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
  accepter_name text;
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
    'avatar_url', inviter.avatar_url,
    'rank', inviter.rank,
    'points', inviter.points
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

  select p.display_name into accepter_name from public.profiles p where p.id = me;
  perform private.notify_user(
    inviter.id,
    'invite_accepted',
    coalesce(accepter_name, 'Someone') || ' used your invite link',
    'They sent you a friend request.',
    me,
    jsonb_build_object('from_user_id', me)
  );

  return jsonb_build_object('status', 'requested', 'inviter', inviter_json);
end;
$$;

revoke all on function private.reward_settings_row() from public, anon, authenticated;
revoke all on function private.rank_for_points(integer) from public, anon, authenticated;
revoke all on function private.refresh_profile_points(uuid, boolean) from public, anon, authenticated;
revoke all on function private.award_points(uuid, integer, text, text, uuid, date, boolean) from public, anon, authenticated;
revoke all on function private.reverse_source_points(text, uuid, boolean) from public, anon, authenticated;
revoke all on function private.day_points(uuid, text, date) from public, anon, authenticated;
revoke all on function private.dishes_logged_on(uuid, date) from public, anon, authenticated;
revoke all on function private.notify_user(uuid, text, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.find_clear_recommendation(uuid, uuid, text) from public, anon, authenticated;
revoke all on function private.apply_recommendation_match(public.dish_entries, text, uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function private.award_dish_log(public.dish_entries, boolean) from public, anon, authenticated;
revoke all on function private.award_restaurant_add(public.restaurants, boolean) from public, anon, authenticated;
revoke all on function private.award_rec_send(uuid, text, uuid, uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function private.refresh_rec_tried_points(public.dish_entries, boolean) from public, anon, authenticated;
revoke all on function private.backfill_rewards() from public, anon, authenticated;
revoke all on function private.mark_internal_rewards() from public, anon, authenticated;

grant execute on function private.reward_settings_row() to service_role;
grant execute on function private.rank_for_points(integer) to service_role;
grant execute on function private.refresh_profile_points(uuid, boolean) to service_role;
grant execute on function private.award_points(uuid, integer, text, text, uuid, date, boolean) to service_role;
grant execute on function private.reverse_source_points(text, uuid, boolean) to service_role;
grant execute on function private.backfill_rewards() to service_role;

revoke all on function public.link_dish_recommendation(uuid, text, uuid) from public, anon;
grant execute on function public.link_dish_recommendation(uuid, text, uuid) to authenticated, service_role;

revoke all on function public.thank_recommender(uuid) from public, anon;
grant execute on function public.thank_recommender(uuid) to authenticated, service_role;

revoke all on function public.mark_notification_read(uuid) from public, anon;
grant execute on function public.mark_notification_read(uuid) to authenticated, service_role;

revoke all on function public.mark_all_notifications_read() from public, anon;
grant execute on function public.mark_all_notifications_read() to authenticated, service_role;

revoke all on function public.friends_monthly_explorers() from public, anon;
grant execute on function public.friends_monthly_explorers() to authenticated, service_role;

revoke all on function public.lookup_friend_invite(text) from public;
grant execute on function public.lookup_friend_invite(text) to anon, authenticated, service_role;

revoke all on function public.people_you_may_know() from public, anon;
grant execute on function public.people_you_may_know() to authenticated, service_role;

revoke all on function public.accept_friend_invite(text) from public, anon;
grant execute on function public.accept_friend_invite(text) to authenticated, service_role;

select private.backfill_rewards();
