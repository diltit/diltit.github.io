import type { FriendSuggestion, Friendship, PublicProfile } from '../types'

export function peopleYouMayKnow(input: {
  meId: string
  friendships: Friendship[]
  profiles: PublicProfile[]
  dismissedIds?: Iterable<string>
  limit?: number
}): FriendSuggestion[] {
  const dismissed = new Set(input.dismissedIds ?? [])
  const related = new Set<string>([input.meId])
  const myFriends = new Set<string>()

  for (const friendship of input.friendships) {
    const involvesMe = friendship.requesterId === input.meId || friendship.addresseeId === input.meId
    if (!involvesMe) continue
    const other = friendship.requesterId === input.meId ? friendship.addresseeId : friendship.requesterId
    related.add(other)
    if (friendship.status === 'accepted') myFriends.add(other)
  }

  const mutual = new Map<string, Set<string>>()
  for (const friendId of myFriends) {
    for (const friendship of input.friendships) {
      if (friendship.status !== 'accepted') continue
      const other =
        friendship.requesterId === friendId
          ? friendship.addresseeId
          : friendship.addresseeId === friendId
            ? friendship.requesterId
            : null
      if (!other || related.has(other) || dismissed.has(other)) continue
      const set = mutual.get(other) ?? new Set<string>()
      set.add(friendId)
      mutual.set(other, set)
    }
  }

  const profiles = new Map(input.profiles.map((profile) => [profile.id, profile]))
  return [...mutual.entries()]
    .map(([id, friends]) => {
      const profile = profiles.get(id)
      if (!profile) return null
      return { ...profile, mutualCount: friends.size }
    })
    .filter((item): item is FriendSuggestion => item !== null)
    .sort(
      (a, b) =>
        b.mutualCount - a.mutualCount || a.displayName.localeCompare(b.displayName) || a.handle.localeCompare(b.handle),
    )
    .slice(0, input.limit ?? 24)
}
