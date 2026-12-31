import { describe, expect, it } from 'vitest'
import { peopleYouMayKnow } from './suggestions'
import type { Friendship, PublicProfile } from '../types'

const profiles: PublicProfile[] = [
  person('eddie', 'Eddie', 'eddie'),
  person('maya', 'Maya Chen', 'maya'),
  person('jordan', 'Jordan Hale', 'jordan'),
  person('sam', 'Sam Okonkwo', 'sam'),
  person('riley', 'Riley Cho', 'riley'),
  person('casey', 'Casey Nguyen', 'casey'),
  person('priya', 'Priya Shah', 'priya'),
  person('nico', 'Nico Alvarez', 'nico'),
]

const friendships: Friendship[] = [
  bond('eddie', 'maya', 'accepted'),
  bond('jordan', 'eddie', 'accepted'),
  bond('eddie', 'sam', 'accepted'),
  bond('maya', 'jordan', 'accepted'),
  bond('sam', 'maya', 'accepted'),
  bond('jordan', 'sam', 'accepted'),
  bond('maya', 'riley', 'accepted'),
  bond('jordan', 'riley', 'accepted'),
  bond('sam', 'casey', 'accepted'),
  bond('priya', 'eddie', 'pending'),
]

describe('people you may know', () => {
  it('ranks friends of friends by mutual count and skips yourself', () => {
    const suggestions = peopleYouMayKnow({ meId: 'eddie', friendships, profiles })
    expect(suggestions.map((item) => item.handle)).toEqual(['riley', 'casey'])
    expect(suggestions[0]?.mutualCount).toBe(2)
    expect(suggestions[1]?.mutualCount).toBe(1)
    expect(suggestions.some((item) => item.id === 'eddie')).toBe(false)
  })

  it('excludes current friends, pending requests, and dismissed people', () => {
    const suggestions = peopleYouMayKnow({
      meId: 'eddie',
      friendships,
      profiles,
      dismissedIds: ['casey'],
    })
    expect(suggestions.map((item) => item.id)).toEqual(['riley'])
    expect(suggestions.some((item) => item.id === 'maya' || item.id === 'priya')).toBe(false)
  })

  it('does not suggest people who share no accepted friend', () => {
    const suggestions = peopleYouMayKnow({ meId: 'eddie', friendships, profiles })
    expect(suggestions.some((item) => item.id === 'nico')).toBe(false)
  })

  it('returns only public profile fields plus the mutual count', () => {
    const [first] = peopleYouMayKnow({ meId: 'eddie', friendships, profiles })
    expect(first).toEqual({
      id: 'riley',
      displayName: 'Riley Cho',
      handle: 'riley',
      avatarColor: '#593E66',
      avatarUrl: null,
      mutualCount: 2,
    })
    expect(first).not.toHaveProperty('email')
    expect(first).not.toHaveProperty('isAdmin')
  })
})

function person(id: string, displayName: string, handle: string): PublicProfile {
  return { id, displayName, handle, avatarColor: '#593E66', avatarUrl: null }
}

function bond(requesterId: string, addresseeId: string, status: Friendship['status']): Friendship {
  return {
    id: `${requesterId}-${addresseeId}`,
    requesterId,
    addresseeId,
    status,
    createdAt: '',
    updatedAt: '',
  }
}
