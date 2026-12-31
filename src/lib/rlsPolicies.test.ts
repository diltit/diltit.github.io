import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const schema = readFileSync(resolve(__dirname, '../../supabase/schema.sql'), 'utf8')
const migration = readFileSync(resolve(__dirname, '../../supabase/migrations/006_profile_privacy_and_data_guards.sql'), 'utf8')
const migration007 = readFileSync(resolve(__dirname, '../../supabase/migrations/007_group_cap_and_profile_grants.sql'), 'utf8')
const migration008 = readFileSync(resolve(__dirname, '../../supabase/migrations/008_friend_invites_and_suggestions.sql'), 'utf8')
const migration009 = readFileSync(resolve(__dirname, '../../supabase/migrations/009_ranks_rewards_and_notifications.sql'), 'utf8')

describe('schema guards', () => {
  it('hides profiles from anonymous clients and keeps is_admin off the granted columns', () => {
    expect(schema).toMatch(/create policy "Read profiles"\s+on public\.profiles for select\s+to authenticated/)
    expect(schema).not.toMatch(/create policy "Read profiles"\s+on public\.profiles for select\s+to anon/)
    expect(schema).toContain('grant select (id, display_name, handle, avatar_color, avatar_url, created_at, updated_at, points, rank)')
    expect(schema).toContain('revoke all on table public.profiles from anon')
    expect(schema).toContain('handle_taken')
    expect(migration).toContain('handle_taken')
    expect(migration007).toContain('revoke all on table public.profiles from anon')
    expect(migration007).toContain('at most 10 active groups')
    expect(migration007).toContain('having count(g.id) >= 9')
  })

  it('requires recommendation dish links to belong to the sender', () => {
    expect(schema).toContain('d.user_id = (select auth.uid())')
    expect(migration).toContain('d.user_id = (select auth.uid())')
  })

  it('restricts avatar URLs to the project storage bucket', () => {
    expect(schema).toContain('profiles_avatar_url_storage')
    expect(migration).toContain('profiles_avatar_url_storage')
  })

  it('keeps invite lookup and friend suggestions from listing every profile', () => {
    expect(schema).toContain('create table if not exists public.friend_invites')
    expect(schema).toContain('lookup_friend_invite')
    expect(schema).toContain('people_you_may_know')
    expect(schema).toContain('revoke all on function public.people_you_may_know() from public, anon')
    expect(schema).toContain('grant execute on function public.lookup_friend_invite(text) to anon, authenticated, service_role')
    expect(migration008).toContain("set search_path = ''")
    expect(migration008).toContain('revoke all on table public.friend_invites from anon, authenticated')
    expect(migration008).toContain('p.display_name, p.handle, p.avatar_color, p.avatar_url')
    expect(migration008).toContain("'display_name', inviter.display_name")
    expect(migration008).not.toContain('inviter.is_admin')
    expect(migration008).not.toContain('inviter.email')
  })

  it('keeps the point ledger client-read-only and notifications private', () => {
    expect(schema).toContain('revoke all on table public.point_ledger from anon, authenticated')
    expect(schema).toContain('grant select on table public.point_ledger to authenticated')
    expect(schema).toContain('Read your notifications')
    expect(schema).toContain('grant update (read_at) on table public.notifications to authenticated')
    expect(migration009).toContain('revoke all on table public.point_ledger from anon, authenticated')
    expect(migration009).toContain("set search_path = ''")
    expect(migration009).not.toContain('grant insert on table public.point_ledger')
    expect(migration009).not.toContain('grant update on table public.point_ledger')
    expect(migration009).toContain('drop function if exists public.lookup_friend_invite(text);')
    expect(migration009).toContain('drop function if exists public.people_you_may_know();')
    expect(migration009).toContain('grant execute on function public.lookup_friend_invite(text) to anon, authenticated, service_role')
  })
})
