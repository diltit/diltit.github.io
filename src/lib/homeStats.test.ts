import { describe, expect, it } from 'vitest'
import { homeNotebookStats } from './homeStats'
import type { DishEntry } from '../types'

function dish(partial: Partial<DishEntry> & Pick<DishEntry, 'userId' | 'verdict' | 'mustOrderAgain'>): DishEntry {
  return {
    id: partial.id ?? crypto.randomUUID(),
    restaurantId: 'r1',
    dishName: 'Pie',
    category: 'main',
    rating: null,
    notes: '',
    triedAt: '2026-01-01',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  }
}

describe('homeNotebookStats', () => {
  it('counts only the signed-in user’s loved and must-order dishes', () => {
    const dishes = [
      dish({ userId: 'eddie', verdict: 'loved', mustOrderAgain: true }),
      dish({ userId: 'eddie', verdict: 'loved', mustOrderAgain: false }),
      dish({ userId: 'eddie', verdict: 'liked', mustOrderAgain: true }),
      dish({ userId: 'maya', verdict: 'loved', mustOrderAgain: true }),
    ]
    expect(homeNotebookStats(dishes, 'eddie')).toEqual({ loved: 2, must: 2 })
  })
})
