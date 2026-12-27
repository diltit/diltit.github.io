-- Did I Like That? — profile privacy, restaurant uniqueness, recommendation ownership, and avatar URLs
-- Run this entire file once in the Supabase SQL Editor on an existing database
-- after 005_friendship_membership_and_restaurant_guards.sql.
-- It is safe to run again. It does not delete profiles, restaurants, dishes, friendships, or groups.
-- If two restaurants already share the same name, city, and state, the unique index is skipped
-- and a lookup index is created instead so existing rows stay in place.

-- Profiles stay readable to signed-in people for names, handles, and photos.
-- Anonymous clients can no longer dump the table. Handle checks during sign-up
-- use handle_taken(), which returns only true or false.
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

revoke all on function public.handle_taken(text) from public;
grant execute on function public.handle_taken(text) to anon, authenticated, service_role;

drop policy if exists "Read profiles" on public.profiles;
create policy "Read profiles"
  on public.profiles for select
  to authenticated
  using (true);

revoke select on public.profiles from anon, authenticated;
grant select (id, display_name, handle, avatar_color, avatar_url, created_at, updated_at)
  on public.profiles to authenticated;

-- Same place means the same normalized name, city, and state. Two Starbucks in
-- different cities can both exist. A lookup index is always added. The unique
-- index is added only when current rows would not violate it.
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

-- A recommendation can point at a dish only when that dish belongs to the sender.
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

-- Avatar URLs must be empty or a public object in this project's avatars bucket.
-- Any existing third-party URL is cleared so the new check can be added without
-- deleting the profile.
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
