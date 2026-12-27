-- Did I Like That? — friendship identity, group membership visibility, and shared restaurant deletes
-- Run this entire file once in the Supabase SQL Editor on an existing database.
-- It is safe to run again. It does not delete profiles, restaurants, dishes, friendships, or groups.

-- Friendship rows keep the same two people. Only status can change, and only
-- the addressee can accept a request that is still pending.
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

drop policy if exists "Accept a request sent to you" on public.friendships;
create policy "Accept a request sent to you"
  on public.friendships for update
  to authenticated
  using (addressee_id = (select auth.uid()) and status = 'pending')
  with check (addressee_id = (select auth.uid()) and status = 'accepted');

revoke update on public.friendships from authenticated;
grant update (status) on public.friendships to authenticated;

-- A shared place stays until nobody else has logs, recommendations, or saved
-- dishes there. The creator can still edit it.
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

-- Approved memberships are visible to people in the group, the creator, and
-- site admins. Pending and declined rows stay limited to the person, group
-- admins, the creator, and site admins.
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

revoke all on function private.freeze_friendship_parties() from public, anon;
grant execute on function private.freeze_friendship_parties() to authenticated, service_role;

revoke all on function private.guard_restaurant_delete() from public, anon;
grant execute on function private.guard_restaurant_delete() to authenticated, service_role;
