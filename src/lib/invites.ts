import type { Friendship, InviteAcceptResult, InviteAcceptStatus, PublicProfile } from '../types'

export const PENDING_INVITE_KEY = 'diltit.pendingInvite'
export const INVITE_TOKEN_PATTERN = /^[a-f0-9]{32,64}$/

export function normalizeInviteToken(value: string | null | undefined): string | null {
  const clean = (value ?? '').trim().toLowerCase()
  return INVITE_TOKEN_PATTERN.test(clean) ? clean : null
}

export function invitePath(token: string): string {
  return `/invite/${token}`
}

export function inviteUrl(token: string, origin = typeof window === 'undefined' ? '' : window.location.origin): string {
  return `${origin}${invitePath(token)}`
}

export function readPendingInvite(storage: Pick<Storage, 'getItem'> | null = safeStorage()): string | null {
  if (!storage) return null
  try {
    return normalizeInviteToken(storage.getItem(PENDING_INVITE_KEY))
  } catch {
    return null
  }
}

export function writePendingInvite(token: string, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  const clean = normalizeInviteToken(token)
  if (!clean || !storage) return
  try {
    storage.setItem(PENDING_INVITE_KEY, clean)
  } catch {
    /* ignore quota errors */
  }
}

export function clearPendingInvite(storage: Pick<Storage, 'removeItem'> | null = safeStorage()): void {
  if (!storage) return
  try {
    storage.removeItem(PENDING_INVITE_KEY)
  } catch {
    /* ignore */
  }
}

export function inviteResultMessage(result: InviteAcceptResult): string {
  const name = result.inviter?.displayName ?? 'That person'
  switch (result.status) {
    case 'requested':
      return `Friend request sent to ${name}.`
    case 'accepted':
      return `You and ${name} are friends.`
    case 'already_friends':
      return `You’re already friends with ${name}.`
    case 'outgoing_pending':
      return `You already sent ${name} a request.`
    case 'self':
      return 'That’s your own invite link.'
    case 'invalid':
      return 'That invite link is invalid or was reset.'
  }
}

export function inviteIsComplete(status: InviteAcceptStatus): boolean {
  return status !== 'invalid'
}

export function resolveInviteAccept(input: {
  token: string
  meId: string
  invites: Record<string, string>
  friendships: Friendship[]
  profiles: Record<string, PublicProfile>
}): InviteAcceptResult {
  const token = normalizeInviteToken(input.token)
  if (!token) return { status: 'invalid', inviter: null }
  const inviterId = Object.entries(input.invites).find(([, value]) => value === token)?.[0]
  const inviter = inviterId ? input.profiles[inviterId] ?? null : null
  if (!inviterId || !inviter) return { status: 'invalid', inviter: null }
  if (inviterId === input.meId) return { status: 'self', inviter }

  const existing = input.friendships.find(
    (friendship) =>
      (friendship.requesterId === input.meId && friendship.addresseeId === inviterId) ||
      (friendship.requesterId === inviterId && friendship.addresseeId === input.meId),
  )
  if (existing?.status === 'accepted') return { status: 'already_friends', inviter }
  if (existing?.status === 'pending' && existing.addresseeId === input.meId) return { status: 'accepted', inviter }
  if (existing?.status === 'pending') return { status: 'outgoing_pending', inviter }
  return { status: 'requested', inviter }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}
