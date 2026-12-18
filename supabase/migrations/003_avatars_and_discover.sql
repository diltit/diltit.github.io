-- Did I Like That? — profile photos, avatar storage, and restaurant coordinates
-- Run this entire file once in the Supabase SQL Editor on an existing database.
-- It is safe to run again. It does not delete profiles, restaurants, dishes, or files.

-- Profile photos. Initials stay the fallback when this is empty.
alter table public.profiles add column if not exists avatar_url text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_avatar_url_length') then
    alter table public.profiles
      add constraint profiles_avatar_url_length check (avatar_url is null or char_length(avatar_url) <= 2048);
  end if;
end $$;

-- Optional coordinates for later proximity search and local partner offers.
-- The app does not require them today, and existing rows stay intact.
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

create index if not exists restaurants_coords_idx
  on public.restaurants (latitude, longitude)
  where latitude is not null and longitude is not null;

-- Public bucket for profile photos. Anyone with the URL can view a photo.
-- Uploads still require a signed-in user writing into their own folder.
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
