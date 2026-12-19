-- Did I Like That? — site admins, group archive, and group guardrails
-- Run this entire file once in the Supabase SQL Editor on an existing database.
-- It is safe to run again. It does not delete profiles, restaurants, dishes, or groups.

-- Site admins. Regular users cannot promote themselves: the column is not
-- updatable from the app, and a trigger rejects any signed-in change.
alter table public.profiles add column if not exists is_admin boolean;
update public.profiles set is_admin = false where is_admin is null;
alter table public.profiles alter column is_admin set default false;
alter table public.profiles alter column is_admin set not null;

create index if not exists profiles_is_admin_idx
  on public.profiles (id)
  where is_admin = true;

-- Archived groups stay in the table. They drop out of browse lists and the
-- per-user creation cap, and site admins can still see them.
alter table public.groups add column if not exists archived_at timestamptz;

create index if not exists groups_archived_at_idx
  on public.groups (archived_at);

create index if not exists groups_created_by_active_idx
  on public.groups (created_by)
  where archived_at is null;

-- If two active groups already share a normalized name, keep the oldest and
-- suffix the rest so the unique index can be added without deleting rows.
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

drop trigger if exists protect_profile_admin_flag on public.profiles;
create trigger protect_profile_admin_flag
  before insert or update on public.profiles
  for each row execute function private.protect_profile_admin_flag();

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

  if active_count >= 5 then
    raise exception 'You can keep at most 5 active groups. Archive one before creating another.';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_group_creation_cap on public.groups;
create trigger enforce_group_creation_cap
  before insert or update of archived_at, created_by on public.groups
  for each row execute function private.enforce_group_creation_cap();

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

drop trigger if exists guard_group_archive on public.groups;
create trigger guard_group_archive
  before update of archived_at on public.groups
  for each row execute function private.guard_group_archive();

-- Group mates should not keep sharing dishes through an archived group.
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

-- App users can edit their public profile fields. is_admin stays off that list.
revoke update on public.profiles from authenticated;
grant update (display_name, handle, avatar_color, avatar_url) on public.profiles to authenticated;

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
        having count(g.id) >= 4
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

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

revoke all on function public.admin_get_dashboard_metrics() from public, anon;
grant execute on function public.admin_get_dashboard_metrics() to authenticated, service_role;

revoke all on function public.admin_manage_group(uuid, text, text) from public, anon;
grant execute on function public.admin_manage_group(uuid, text, text) to authenticated, service_role;

revoke all on function private.user_is_admin(uuid) from public, anon;
grant execute on function private.user_is_admin(uuid) to authenticated, service_role;

revoke all on function private.protect_profile_admin_flag() from public, anon;
grant execute on function private.protect_profile_admin_flag() to authenticated, service_role;

revoke all on function private.enforce_group_creation_cap() from public, anon;
grant execute on function private.enforce_group_creation_cap() to authenticated, service_role;

revoke all on function private.guard_group_archive() from public, anon;
grant execute on function private.guard_group_archive() to authenticated, service_role;

-- After this file runs, grant the first site admin in the SQL editor:
-- update public.profiles set is_admin = true where handle = 'your_handle';
