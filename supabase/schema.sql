-- Did I Like That?
-- Run this entire file once in the Supabase SQL Editor (New query, paste, Run).
-- It is safe to run again: functions, policies, and triggers are replaced.
-- It does not delete existing rows.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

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

-- Profiles are public to read (name, handle, color only — no email).
-- Email lives in auth.users and is never copied here.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  handle text not null,
  avatar_color text not null default '#9E3F22',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_handle_format check (handle ~ '^[a-z0-9_]{3,20}$'),
  constraint profiles_handle_unique unique (handle),
  constraint profiles_display_name_length check (char_length(btrim(display_name)) between 1 and 40),
  constraint profiles_avatar_color_format check (avatar_color ~ '^#[0-9A-Fa-f]{6}$')
);

-- Shared places. Dish logs stay personal; the restaurant record is the page friends gather on.
create table if not exists public.restaurants (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles (id) on delete set null,
  name text not null,
  cuisine text not null default '',
  neighborhood text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint restaurants_name_length check (char_length(btrim(name)) between 1 and 80),
  constraint restaurants_cuisine_length check (char_length(cuisine) <= 40),
  constraint restaurants_neighborhood_length check (char_length(neighborhood) <= 80),
  constraint restaurants_notes_length check (char_length(notes) <= 500)
);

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

-- One friendship per pair, no matter who sent the request.
create unique index if not exists friendships_pair_idx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create unique index if not exists want_to_try_unique_dish
  on public.want_to_try (user_id, restaurant_id, lower(dish_name));

-- Lookup indexes for the screens the app actually loads, plus trigram indexes
-- so a later server-side search does not have to scan the whole table.
create index if not exists restaurants_created_by_idx on public.restaurants (created_by);
create index if not exists restaurants_name_trgm_idx on public.restaurants using gin (name gin_trgm_ops);
create index if not exists restaurants_cuisine_idx on public.restaurants (lower(cuisine));

create index if not exists dish_entries_user_idx on public.dish_entries (user_id);
create index if not exists dish_entries_restaurant_idx on public.dish_entries (restaurant_id);
create index if not exists dish_entries_restaurant_user_idx on public.dish_entries (restaurant_id, user_id);
create index if not exists dish_entries_verdict_idx on public.dish_entries (verdict);
create index if not exists dish_entries_tried_idx on public.dish_entries (tried_at desc);
create index if not exists dish_entries_dish_name_trgm_idx on public.dish_entries using gin (dish_name gin_trgm_ops);

create index if not exists friendships_requester_idx on public.friendships (requester_id);
create index if not exists friendships_addressee_idx on public.friendships (addressee_id);

create index if not exists recommendations_to_idx on public.recommendations (to_user_id, created_at desc);
create index if not exists recommendations_from_idx on public.recommendations (from_user_id, created_at desc);
create index if not exists recommendations_restaurant_idx on public.recommendations (restaurant_id);
create index if not exists recommendations_dish_entry_idx on public.recommendations (dish_entry_id);

create index if not exists want_to_try_user_idx on public.want_to_try (user_id, created_at desc);
create index if not exists want_to_try_restaurant_idx on public.want_to_try (restaurant_id);
create index if not exists want_to_try_recommendation_idx on public.want_to_try (recommendation_id);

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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.restaurants enable row level security;
alter table public.dish_entries enable row level security;
alter table public.friendships enable row level security;
alter table public.recommendations enable row level security;
alter table public.want_to_try enable row level security;

drop policy if exists "Read profiles" on public.profiles;
create policy "Read profiles"
  on public.profiles for select
  to anon, authenticated
  using (true);

drop policy if exists "Edit your profile" on public.profiles;
create policy "Edit your profile"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists "Read restaurants" on public.restaurants;
create policy "Read restaurants"
  on public.restaurants for select
  to authenticated
  using (true);

drop policy if exists "Add restaurants" on public.restaurants;
create policy "Add restaurants"
  on public.restaurants for insert
  to authenticated
  with check (created_by = auth.uid());

drop policy if exists "Edit restaurants you added" on public.restaurants;
create policy "Edit restaurants you added"
  on public.restaurants for update
  to authenticated
  using (created_by = auth.uid())
  with check (created_by = auth.uid());

drop policy if exists "Delete restaurants you added" on public.restaurants;
create policy "Delete restaurants you added"
  on public.restaurants for delete
  to authenticated
  using (created_by = auth.uid());

drop policy if exists "Read your dishes and your friends dishes" on public.dish_entries;
create policy "Read your dishes and your friends dishes"
  on public.dish_entries for select
  to authenticated
  using (user_id = auth.uid() or private.are_friends(user_id, auth.uid()));

drop policy if exists "Log your own dishes" on public.dish_entries;
create policy "Log your own dishes"
  on public.dish_entries for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Edit your own dishes" on public.dish_entries;
create policy "Edit your own dishes"
  on public.dish_entries for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Delete your own dishes" on public.dish_entries;
create policy "Delete your own dishes"
  on public.dish_entries for delete
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Read your friendships" on public.friendships;
create policy "Read your friendships"
  on public.friendships for select
  to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists "Send a friend request" on public.friendships;
create policy "Send a friend request"
  on public.friendships for insert
  to authenticated
  with check (requester_id = auth.uid() and status = 'pending');

drop policy if exists "Accept a request sent to you" on public.friendships;
create policy "Accept a request sent to you"
  on public.friendships for update
  to authenticated
  using (addressee_id = auth.uid())
  with check (addressee_id = auth.uid() and status = 'accepted');

drop policy if exists "Cancel decline or unfriend" on public.friendships;
create policy "Cancel decline or unfriend"
  on public.friendships for delete
  to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists "Read recommendations you sent or received" on public.recommendations;
create policy "Read recommendations you sent or received"
  on public.recommendations for select
  to authenticated
  using (from_user_id = auth.uid() or to_user_id = auth.uid());

drop policy if exists "Recommend a dish to a friend" on public.recommendations;
create policy "Recommend a dish to a friend"
  on public.recommendations for insert
  to authenticated
  with check (
    from_user_id = auth.uid()
    and private.are_friends(from_user_id, to_user_id)
  );

drop policy if exists "Dismiss a recommendation" on public.recommendations;
create policy "Dismiss a recommendation"
  on public.recommendations for delete
  to authenticated
  using (from_user_id = auth.uid() or to_user_id = auth.uid());

drop policy if exists "Read your want to try list" on public.want_to_try;
create policy "Read your want to try list"
  on public.want_to_try for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Save a dish to try" on public.want_to_try;
create policy "Save a dish to try"
  on public.want_to_try for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and (
      recommendation_id is null
      or exists (
        select 1
        from public.recommendations r
        where r.id = recommendation_id
          and r.to_user_id = auth.uid()
      )
    )
  );

drop policy if exists "Remove a dish you wanted to try" on public.want_to_try;
create policy "Remove a dish you wanted to try"
  on public.want_to_try for delete
  to authenticated
  using (user_id = auth.uid());

revoke all on schema private from public;
grant usage on schema private to authenticated;

grant usage on schema public to anon, authenticated;

grant select on public.profiles to anon, authenticated;
grant update on public.profiles to authenticated;

grant select, insert, update, delete on public.restaurants to authenticated;
grant select, insert, update, delete on public.dish_entries to authenticated;
grant select, insert, update, delete on public.friendships to authenticated;
grant select, insert, delete on public.recommendations to authenticated;
grant select, insert, delete on public.want_to_try to authenticated;

-- Signup runs as the auth admin and needs the public trigger function.
-- Trigger-returning functions are not exposed as an API endpoint.
grant execute on function public.handle_new_user() to supabase_auth_admin;

revoke all on function private.set_updated_at() from public, anon;
grant execute on function private.set_updated_at() to authenticated, service_role;

revoke all on function private.are_friends(uuid, uuid) from public, anon;
grant execute on function private.are_friends(uuid, uuid) to authenticated, service_role;
