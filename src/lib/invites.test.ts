import { describe, expect, it } from 'vitest'
import {
  clearPendingInvite,
  invitePath,
  inviteResultMessage,
  inviteUrl,
  normalizeInviteToken,
  readPendingInvite,
  resolveInviteAccept,
  writePendingInvite,
} from './invites'
import type { Friendship, PublicProfile } from '../types'

const MAYA: PublicProfile = {
  id: 'maya',
  displayName: 'Maya Chen',
  handle: 'maya',
  avatarColor: '#2C5A38',
  avatarUrl: null,
}
const EDDIE: PublicProfile = {
  id: 'eddie',
  displayName: 'Eddie',
  handle: 'eddie',
  avatarColor: '#9E3F22',
  avatarUrl: null,
}

const TOKEN = '7c3e9a1f0b8d4e26c5a9173f8e2d0b4a6c91'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial }
  return {
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value
    },
    removeItem: (key: string) => {
      delete data[key]
    },
  }
}

describe('invite tokens', () => {
  it('accepts unguessable hex tokens and rejects user ids or short codes', () => {
    expect(normalizeInviteToken(TOKEN)).toBe(TOKEN)
    expect(normalizeInviteToken(` ${TOKEN.toUpperCase()} `)).toBe(TOKEN)
    expect(normalizeInviteToken('maya')).toBeNull()
    expect(normalizeInviteToken('11111111-1111-4111-8111-111111111111')).toBeNull()
    expect(normalizeInviteToken('abc')).toBeNull()
  })

  it('builds a GitHub Pages friendly path without a raw user id', () => {
    expect(invitePath(TOKEN)).toBe(`/invite/${TOKEN}`)
    expect(inviteUrl(TOKEN, 'https://diltit.github.io')).toBe(`https://diltit.github.io/invite/${TOKEN}`)
    expect(inviteUrl(TOKEN, 'https://diltit.github.io')).not.toContain(MAYA.id)
  })

  it('keeps a pending invite through storage until it is cleared', () => {
    const storage = memoryStorage()
    writePendingInvite(TOKEN, storage)
    expect(readPendingInvite(storage)).toBe(TOKEN)
    writePendingInvite('not-a-token', storage)
    expect(readPendingInvite(storage)).toBe(TOKEN)
    clearPendingInvite(storage)
    expect(readPendingInvite(storage)).toBeNull()
  })
})

describe('invite accept outcomes', () => {
  const invites = { maya: TOKEN }
  const profiles = { maya: MAYA, eddie: EDDIE }

  it('creates a request when the two people are not connected', () => {
    expect(
      resolveInviteAccept({ token: TOKEN, meId: 'eddie', invites, friendships: [], profiles }),
    ).toEqual({ status: 'requested', inviter: MAYA })
  })

  it('accepts a pending request the inviter already sent', () => {
    const friendships: Friendship[] = [
      {
        id: 'f1',
        requesterId: 'maya',
        addresseeId: 'eddie',
        status: 'pending',
        createdAt: '',
        updatedAt: '',
      },
    ]
    expect(resolveInviteAccept({ token: TOKEN, meId: 'eddie', invites, friendships, profiles }).status).toBe('accepted')
  })

  it('handles already friends, outgoing pending, self, and a bad token', () => {
    const accepted: Friendship[] = [
      { id: 'f1', requesterId: 'eddie', addresseeId: 'maya', status: 'accepted', createdAt: '', updatedAt: '' },
    ]
    const outgoing: Friendship[] = [
      { id: 'f2', requesterId: 'eddie', addresseeId: 'maya', status: 'pending', createdAt: '', updatedAt: '' },
    ]
    expect(resolveInviteAccept({ token: TOKEN, meId: 'eddie', invites, friendships: accepted, profiles }).status).toBe(
      'already_friends',
    )
    expect(resolveInviteAccept({ token: TOKEN, meId: 'eddie', invites, friendships: outgoing, profiles }).status).toBe(
      'outgoing_pending',
    )
    expect(resolveInviteAccept({ token: TOKEN, meId: 'maya', invites, friendships: [], profiles }).status).toBe('self')
    expect(resolveInviteAccept({ token: 'nope', meId: 'eddie', invites, friendships: [], profiles })).toEqual({
      status: 'invalid',
      inviter: null,
    })
    expect(inviteResultMessage({ status: 'invalid', inviter: null })).toMatch(/invalid or was reset/)
  })
})
