-- Did I Like That? — raise the active-group creation cap to 10, and revoke
-- leftover anon write privileges on profiles (and anon table access elsewhere).
-- Run this entire file once in the Supabase SQL Editor on an existing database
-- after 006_profile_privacy_and_data_guards.sql.
-- It is safe to run again. It does not delete profiles, restaurants, dishes, or groups.

-- Active (unarchived) groups a non-admin user creates: 10 instead of 5.
-- Joining groups stays unlimited. Site admins stay exempt.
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

  -- Archiving never needs the cap. Creating or restoring an active group does.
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

-- Admin dashboard: flag people at 9+ active created groups (near the new cap of 10).
create or replace function public.admin_get_dashboard_metrics()
returns jsonb
language plpgsql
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

-- Profiles: anon must not hold table-wide INSERT/UPDATE (or any other privilege).
-- Authenticated keeps column-level SELECT and UPDATE only. Sign-up still uses
-- handle_new_user() as supabase_auth_admin; handle checks use handle_taken().
revoke all on table public.profiles from anon;
revoke all on table public.profiles from authenticated;
grant select (id, display_name, handle, avatar_color, avatar_url, created_at, updated_at)
  on public.profiles to authenticated;
grant update (display_name, handle, avatar_color, avatar_url)
  on public.profiles to authenticated;

-- Other public app tables: anon has no business reading or writing them.
-- Authenticated grants are unchanged from earlier migrations.
revoke all on table public.restaurants from anon;
revoke all on table public.dish_entries from anon;
revoke all on table public.friendships from anon;
revoke all on table public.recommendations from anon;
revoke all on table public.want_to_try from anon;
revoke all on table public.groups from anon;
revoke all on table public.group_members from anon;
revoke all on table public.group_recommendations from anon;
