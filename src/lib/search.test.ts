import { describe, expect, it } from 'vitest'
import { emptySearchState, searchFood, sortDishes } from './search'
import type { DishEntry, Restaurant } from '../types'

const restaurant = (id: string, name: string, updatedAt: string, city = 'Austin', state = 'TX'): Restaurant => ({
  id,
  createdBy: 'eddie',
  name,
  cuisine: 'Italian',
  city,
  state,
  neighborhood: '',
  notes: '',
  latitude: null,
  longitude: null,
  createdAt: updatedAt,
  updatedAt,
})

const dish = (
  overrides: Partial<DishEntry> & Pick<DishEntry, 'id' | 'restaurantId' | 'dishName'>,
): DishEntry => ({
  userId: 'eddie',
  category: 'main',
  verdict: 'loved',
  rating: 5,
  mustOrderAgain: true,
  notes: '',
  triedAt: '2026-01-01',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
})

describe('searchFood', () => {
  it('sorts the directory by the latest dish activity in one pass', () => {
    const restaurants = [restaurant('a', 'Older', '2026-01-01T00:00:00.000Z'), restaurant('b', 'Newer', '2026-01-02T00:00:00.000Z')]
    const dishes = [dish({ id: 'd1', restaurantId: 'a', dishName: 'Pie', updatedAt: '2026-01-03T00:00:00.000Z' })]
    const result = searchFood(emptySearchState(), restaurants, dishes)
    expect(result.directory).toBe(true)
    expect(result.restaurants.map((item) => item.id)).toEqual(['a', 'b'])
  })

  it('filters to the signed-in user’s dishes and sorts by rating', () => {
    const restaurants = [restaurant('a', 'Osteria', '2026-01-01T00:00:00.000Z'), restaurant('b', 'Noodle Bar', '2026-01-01T00:00:00.000Z')]
    const dishes = [
      dish({ id: 'mine-low', restaurantId: 'a', dishName: 'Carbonara', userId: 'eddie', rating: 3, triedAt: '2026-02-01' }),
      dish({ id: 'mine-high', restaurantId: 'b', dishName: 'Ramen', userId: 'eddie', rating: 5, triedAt: '2026-01-15' }),
      dish({ id: 'friend', restaurantId: 'a', dishName: 'Tiramisu', userId: 'maya', rating: 5 }),
    ]
    const result = searchFood(
      { ...emptySearchState(), mineOnly: true, sort: 'rating' },
      restaurants,
      dishes,
      'eddie',
    )
    expect(result.directory).toBe(false)
    expect(result.dishes.map((item) => item.id)).toEqual(['mine-high', 'mine-low'])
    expect(result.restaurants).toHaveLength(0)
  })

  it('matches dish or restaurant text and city/state filters', () => {
    const restaurants = [
      restaurant('a', 'Lantern Room', '2026-01-01T00:00:00.000Z', 'Austin', 'TX'),
      restaurant('b', 'Coastal', '2026-01-01T00:00:00.000Z', 'Houston', 'TX'),
    ]
    const dishes = [
      dish({ id: 'd1', restaurantId: 'a', dishName: 'Pad Thai', userId: 'eddie' }),
      dish({ id: 'd2', restaurantId: 'b', dishName: 'Oysters', userId: 'eddie' }),
    ]
    const byName = searchFood({ ...emptySearchState(), query: 'pad', mineOnly: true }, restaurants, dishes, 'eddie')
    expect(byName.dishes.map((item) => item.id)).toEqual(['d1'])
    const byCity = searchFood(
      { ...emptySearchState(), mineOnly: true, city: 'Houston', state: 'TX' },
      restaurants,
      dishes,
      'eddie',
    )
    expect(byCity.dishes.map((item) => item.id)).toEqual(['d2'])
  })

  it('applies a minimum rating filter', () => {
    const restaurants = [restaurant('a', 'Osteria', '2026-01-01T00:00:00.000Z')]
    const dishes = [
      dish({ id: 'high', restaurantId: 'a', dishName: 'A', rating: 5 }),
      dish({ id: 'mid', restaurantId: 'a', dishName: 'B', rating: 3 }),
      dish({ id: 'none', restaurantId: 'a', dishName: 'C', rating: null }),
    ]
    const result = searchFood({ ...emptySearchState(), mineOnly: true, minRating: 4 }, restaurants, dishes, 'eddie')
    expect(result.dishes.map((item) => item.id)).toEqual(['high'])
  })
})

describe('sortDishes', () => {
  it('orders by restaurant name when requested', () => {
    const restaurants = [restaurant('b', 'Zest', '2026-01-01T00:00:00.000Z'), restaurant('a', 'Arbor', '2026-01-01T00:00:00.000Z')]
    const dishes = [
      dish({ id: '1', restaurantId: 'b', dishName: 'Soup' }),
      dish({ id: '2', restaurantId: 'a', dishName: 'Salad' }),
    ]
    expect(sortDishes(dishes, 'restaurant', restaurants).map((item) => item.id)).toEqual(['2', '1'])
  })
})
