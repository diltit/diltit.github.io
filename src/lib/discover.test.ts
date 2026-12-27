import { describe, expect, it } from 'vitest'
import { buildDiscoverFeed, filterDiscoverFeed } from './discover'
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
  ],
  friendships: [],
  recommendations: [],
  wantToTry: [],
  groups: [],
  groupMembers: [],
  groupRecommendations: [],
}

describe('discover', () => {
  it('includes a friend’s loved dish and filters by city', () => {
    const feed = buildDiscoverFeed(snapshot, 'eddie', [{ id: 'maya', displayName: 'Maya', handle: 'maya', avatarColor: '#000000', avatarUrl: null }], [])
    expect(feed).toHaveLength(1)
    expect(filterDiscoverFeed(feed, 'friends', 'Austin', 'TX')).toHaveLength(1)
    expect(filterDiscoverFeed(feed, 'friends', 'Dallas', 'TX')).toHaveLength(0)
  })
})
