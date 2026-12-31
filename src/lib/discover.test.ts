import { describe, expect, it } from 'vitest'
import { buildDiscoverFeed, filterDiscoverFeed, filterTripFeed } from './discover'
import type { Snapshot } from '../types'

const snapshot: Snapshot = {
  restaurants: [
    {
      id: 'r1',
      createdBy: 'maya',
      name: 'Lantern Room',
      cuisine: 'Thai',
      city: 'Austin',
      state: 'TX',
      neighborhood: '',
      notes: '',
      latitude: null,
      longitude: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'r2',
      createdBy: 'maya',
      name: 'Coastal',
      cuisine: 'Seafood',
      city: 'Houston',
      state: 'TX',
      neighborhood: '',
      notes: '',
      latitude: null,
      longitude: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  dishes: [
    {
      id: 'd1',
      userId: 'maya',
      restaurantId: 'r1',
      dishName: 'Pad Thai',
      category: 'main',
      verdict: 'loved',
      rating: 5,
      mustOrderAgain: true,
      notes: '',
      triedAt: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      author: { id: 'maya', displayName: 'Maya', handle: 'maya', avatarColor: '#000000', avatarUrl: null },
    },
    {
      id: 'd2',
      userId: 'maya',
      restaurantId: 'r2',
      dishName: 'Oysters',
      category: 'appetizer',
      verdict: 'liked',
      rating: 4,
      mustOrderAgain: false,
      notes: '',
      triedAt: '2026-01-03',
      createdAt: '2026-01-03T00:00:00.000Z',
      updatedAt: '2026-01-03T00:00:00.000Z',
      author: { id: 'maya', displayName: 'Maya', handle: 'maya', avatarColor: '#000000', avatarUrl: null },
    },
    {
      id: 'd3',
      userId: 'maya',
      restaurantId: 'r1',
      dishName: 'Spring rolls',
      category: 'appetizer',
      verdict: 'liked',
      rating: 2,
      mustOrderAgain: false,
      notes: '',
      triedAt: '2026-01-04',
      createdAt: '2026-01-04T00:00:00.000Z',
      updatedAt: '2026-01-04T00:00:00.000Z',
      author: { id: 'maya', displayName: 'Maya', handle: 'maya', avatarColor: '#000000', avatarUrl: null },
    },
  ],
  friendships: [],
  recommendations: [],
  wantToTry: [],
  groups: [],
  groupMembers: [],
  groupRecommendations: [],
  notifications: [],
}

const maya = { id: 'maya', displayName: 'Maya', handle: 'maya', avatarColor: '#000000', avatarUrl: null }

describe('discover', () => {
  it('includes a friend’s loved dish and filters by city', () => {
    const feed = buildDiscoverFeed(snapshot, 'eddie', [maya], [])
    expect(feed).toHaveLength(2)
    expect(filterDiscoverFeed(feed, 'friends', 'Austin', 'TX')).toHaveLength(1)
    expect(filterDiscoverFeed(feed, 'friends', 'Dallas', 'TX')).toHaveLength(0)
  })

  it('builds a trip feed of highly rated dishes for a destination', () => {
    const feed = buildDiscoverFeed(snapshot, 'eddie', [maya], [])
    const austin = filterTripFeed(feed, 'friends', 'Austin', 'TX')
    expect(austin).toHaveLength(1)
    expect(austin[0]?.restaurant.id).toBe('r1')
    expect(austin[0]?.endorsements.map((item) => item.dishName)).toEqual(['Pad Thai'])

    const houston = filterTripFeed(feed, 'friends', 'Houston', 'TX')
    expect(houston).toHaveLength(1)
    expect(houston[0]?.endorsements.map((item) => item.dishName)).toEqual(['Oysters'])

    expect(filterTripFeed(feed, 'friends', '', '')).toHaveLength(0)
  })
})
