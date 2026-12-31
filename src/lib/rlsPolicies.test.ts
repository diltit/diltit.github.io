import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const schema = readFileSync(resolve(__dirname, '../../supabase/schema.sql'), 'utf8')
const migration = readFileSync(resolve(__dirname, '../../supabase/migrations/006_profile_privacy_and_data_guards.sql'), 'utf8')
const migration007 = readFileSync(resolve(__dirname, '../../supabase/migrations/007_group_cap_and_profile_grants.sql'), 'utf8')

describe('schema guards', () => {
  it('hides profiles from anonymous clients and keeps is_admin off the granted columns', () => {
    expect(schema).toMatch(/create policy "Read profiles"\s+on public\.profiles for select\s+to authenticated/)
    expect(schema).not.toMatch(/create policy "Read profiles"\s+on public\.profiles for select\s+to anon/)
    expect(schema).toContain('grant select (id, display_name, handle, avatar_color, avatar_url, created_at, updated_at)')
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
})
