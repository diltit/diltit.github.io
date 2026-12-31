import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  REWARD_RULES,
  RANKS,
  clearRecommendationMatch,
  dishLogPoints,
  matchingRecommendations,
  monthlyExplorerBoard,
  rankForPoints,
  rankProgress,
  recSendPoints,
  recTriedPoints,
  restaurantAddPoints,
  restaurantRecsForPrompt,
  type RecCandidate,
} from './rewards'

const migration = readFileSync(resolve(__dirname, '../../supabase/migrations/009_ranks_rewards_and_notifications.sql'), 'utf8')
const schema = readFileSync(resolve(__dirname, '../../supabase/schema.sql'), 'utf8')

const recs: RecCandidate[] = [
  {
    id: 'direct-1',
    kind: 'direct',
    fromUserId: 'jordan',
    restaurantId: 'harbor',
    dishName: 'Brown butter crab roll',
    createdAt: '2026-12-30T19:12:00.000Z',
  },
  {
    id: 'group-1',
    kind: 'group',
    fromUserId: 'maya',
    restaurantId: 'daylily',
    dishName: 'Three cup chicken',
    createdAt: '2026-12-24T19:12:00.000Z',
  },
  {
    id: 'direct-old',
    kind: 'direct',
    fromUserId: 'maya',
    restaurantId: 'harbor',
    dishName: '  Brown butter crab roll ',
    createdAt: '2026-12-20T19:12:00.000Z',
  },
  {
    id: 'own',
    kind: 'direct',
    fromUserId: 'eddie',
    restaurantId: 'harbor',
    dishName: 'Brown butter crab roll',
    createdAt: '2026-12-31T19:12:00.000Z',
  },
]

describe('ranks', () => {
  it('maps points onto the food ranks in order', () => {
    expect(rankForPoints(0)).toBeNull()
    expect(rankForPoints(39)).toBeNull()
    expect(rankForPoints(40)).toBe('Taster')
    expect(rankForPoints(119)).toBe('Taster')
    expect(rankForPoints(120)).toBe('Regular')
    expect(rankForPoints(280)).toBe('Foodie')
    expect(rankForPoints(500)).toBe('Connoisseur')
    expect(rankForPoints(750)).toBe('Critic')
    expect(rankForPoints(1000)).toBe('DILT Legend')
    expect(RANKS.map((rank) => rank.id)).toEqual(['Taster', 'Regular', 'Foodie', 'Connoisseur', 'Critic', 'DILT Legend'])
  })

  it('reports progress toward Taster before the first rank, then toward later ranks', () => {
    expect(rankProgress(12)).toMatchObject({ rank: null, nextRank: 'Taster', remaining: 28, nextAt: 40, points: 12 })
    expect(rankProgress(40)).toMatchObject({ rank: 'Taster', nextRank: 'Regular', remaining: 80, nextAt: 120 })
    expect(rankProgress(1000).nextRank).toBeNull()
    expect(rankProgress(1000).ratio).toBe(1)
  })
})

describe('point rules', () => {
  it('awards a dish log and a note bonus, then halves later logs the same day', () => {
    expect(dishLogPoints({ notes: '', dishesLoggedToday: 0, dishPointsToday: 0 })).toBe(8)
    expect(dishLogPoints({ notes: 'Crisp edges and a soft middle.', dishesLoggedToday: 0, dishPointsToday: 0 })).toBe(12)
    expect(dishLogPoints({ notes: 'too short', dishesLoggedToday: 0, dishPointsToday: 0 })).toBe(8)
    expect(dishLogPoints({ notes: 'Crisp edges and a soft middle.', dishesLoggedToday: 3, dishPointsToday: 36 })).toBe(4)
  })

  it('caps dish points for the UTC day', () => {
    expect(dishLogPoints({ notes: 'A long enough tasting note.', dishesLoggedToday: 1, dishPointsToday: 36 })).toBe(4)
    expect(dishLogPoints({ notes: '', dishesLoggedToday: 4, dishPointsToday: 40 })).toBe(0)
  })

  it('pays more for the first restaurant in DILT and caps restaurant points', () => {
    expect(restaurantAddPoints({ notes: '', firstInDilt: false, restaurantPointsToday: 0 })).toBe(6)
    expect(restaurantAddPoints({ notes: 'Ask for the counter seats.', firstInDilt: true, restaurantPointsToday: 0 })).toBe(18)
    expect(restaurantAddPoints({ notes: '', firstInDilt: true, restaurantPointsToday: 18 })).toBe(0)
  })

  it('weights a loved recommendation try above a skip, and caps rec sends', () => {
    expect(recTriedPoints('loved')).toEqual({ recommender: 35, friend: 15 })
    expect(recTriedPoints('liked')).toEqual({ recommender: 20, friend: 8 })
    expect(recTriedPoints('skip')).toEqual({ recommender: 5, friend: 3 })
    expect(recSendPoints(0)).toBe(2)
    expect(recSendPoints(10)).toBe(0)
    expect(REWARD_RULES.thankYouRecommender).toBe(3)
  })
})

describe('recommendation matching', () => {
  it('matches the same dish at the same restaurant and ignores your own recs', () => {
    const matches = matchingRecommendations(recs, {
      userId: 'eddie',
      restaurantId: 'harbor',
      dishName: 'Brown Butter Crab Roll',
    })
    expect(matches.map((item) => item.id)).toEqual(['direct-1', 'direct-old'])
    expect(clearRecommendationMatch(recs, { userId: 'eddie', restaurantId: 'harbor', dishName: 'Brown butter crab roll' })?.id).toBe(
      'direct-1',
    )
  })

  it('does not treat a different dish or restaurant as a clear match', () => {
    expect(
      clearRecommendationMatch(recs, { userId: 'eddie', restaurantId: 'harbor', dishName: 'Oysters, half dozen' }),
    ).toBeNull()
    expect(
      restaurantRecsForPrompt(recs, { userId: 'eddie', restaurantId: 'harbor', dishName: 'Oysters, half dozen' }).map(
        (item) => item.id,
      ),
    ).toEqual(['direct-1', 'direct-old'])
  })

  it('matches a group recommendation the member can see', () => {
    expect(
      clearRecommendationMatch(recs, { userId: 'eddie', restaurantId: 'daylily', dishName: 'Three cup chicken' })?.kind,
    ).toBe('group')
  })
})

describe('monthly explorer board', () => {
  it('counts first logs at a restaurant this month for you and friends only', () => {
    const board = monthlyExplorerBoard({
      userId: 'eddie',
      friendIds: ['maya'],
      month: '2026-12',
      dishes: [
        { userId: 'eddie', restaurantId: 'a', createdAt: '2026-12-02T00:00:00.000Z' },
        { userId: 'eddie', restaurantId: 'a', createdAt: '2026-12-10T00:00:00.000Z' },
        { userId: 'eddie', restaurantId: 'b', createdAt: '2026-11-30T00:00:00.000Z' },
        { userId: 'maya', restaurantId: 'c', createdAt: '2026-12-04T00:00:00.000Z' },
        { userId: 'sam', restaurantId: 'd', createdAt: '2026-12-04T00:00:00.000Z' },
      ],
    })
    expect(board).toEqual([
      { userId: 'eddie', newSpots: 1 },
      { userId: 'maya', newSpots: 1 },
    ])
  })
})

describe('reward SQL stays aligned with the editable rules', () => {
  it('stores the same thresholds and point values in the migration', () => {
    for (const rank of RANKS) {
      expect(migration).toContain(`('${rank.id}', ${rank.minPoints})`)
    }
    expect(migration).toContain('rank is null or rank in')
    expect(migration).toContain('previous_rank is null')
    expect(schema).toContain("('Taster', 40)")
    expect(schema).toContain("('DILT Legend', 1000)")
    expect(migration).toContain(`dish_log integer not null default ${REWARD_RULES.dishLog}`)
    expect(migration).toContain(`daily_dish_cap integer not null default ${REWARD_RULES.dailyDishCap}`)
    expect(migration).toContain('revoke all on table public.point_ledger from anon, authenticated')
    expect(migration).toContain('Read your notifications')
    expect(schema).toContain('create table if not exists public.point_ledger')
    expect(schema).toContain('create table if not exists public.notifications')
  })
})
