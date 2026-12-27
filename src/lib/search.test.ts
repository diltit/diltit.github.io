import { describe, expect, it } from 'vitest'
import { searchFood } from './search'
import type { DishEntry, Restaurant } from '../types'

const restaurant = (id: string, name: string, updatedAt: string): Restaurant => ({
  id,
  createdBy: 'eddie',
  name,
  cuisine: 'Italian',
  city: 'Austin',
  state: 'TX',
  neighborhood: '',
  notes: '',
  latitude: null,
  longitude: null,
  createdAt: updatedAt,
  updatedAt,
})

const dish = (restaurantId: string, updatedAt: string): DishEntry => ({
  id: `${restaurantId}-${updatedAt}`,
  userId: 'eddie',
  restaurantId,
  dishName: 'Pie',
  category: 'main',
  verdict: 'loved',
  rating: 5,
  mustOrderAgain: true,
  notes: '',
  triedAt: '2026-01-01',
  createdAt: updatedAt,
  updatedAt,
})

describe('searchFood', () => {
  it('sorts the directory by the latest dish activity in one pass', () => {
    const restaurants = [restaurant('a', 'Older', '2026-01-01T00:00:00.000Z'), restaurant('b', 'Newer', '2026-01-02T00:00:00.000Z')]
    const dishes = [dish('a', '2026-01-03T00:00:00.000Z')]
    const result = searchFood(
      { query: '', verdict: 'all', cuisine: 'all', category: 'all', city: '', state: '' },
      restaurants,
      dishes,
    )
    expect(result.directory).toBe(true)
    expect(result.restaurants.map((item) => item.id)).toEqual(['a', 'b'])
  })
})
