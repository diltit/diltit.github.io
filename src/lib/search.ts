import type { Category, DishEntry, Restaurant, Verdict } from '../types'
import { formatCityState, matchesCityState } from './format'

export type DishSort = 'recent' | 'rating' | 'name' | 'restaurant'

export interface SearchState {
  query: string
  verdict: 'all' | Verdict | 'must'
  cuisine: string
  category: 'all' | Category
  city: string
  state: string
  /** When set, only dishes logged by this user (and matching restaurants for directory). */
  mineOnly: boolean
  sort: DishSort
  /** Inclusive minimum rating (1–5). Null means any rating. */
  minRating: number | null
}

export function searchStateFromParams(params: URLSearchParams): SearchState {
  const verdictParam = params.get('verdict')
  const categoryParam = params.get('category')
  const sortParam = params.get('sort')
  const ratingParam = params.get('rating')
  const verdict: SearchState['verdict'] =
    verdictParam === 'loved' || verdictParam === 'liked' || verdictParam === 'skip' || verdictParam === 'must'
      ? verdictParam
      : 'all'
  const category: SearchState['category'] =
    categoryParam === 'appetizer' ||
    categoryParam === 'main' ||
    categoryParam === 'side' ||
    categoryParam === 'dessert' ||
    categoryParam === 'drink'
      ? categoryParam
      : 'all'
  const sort: DishSort =
    sortParam === 'rating' || sortParam === 'name' || sortParam === 'restaurant' || sortParam === 'recent'
      ? sortParam
      : 'recent'
  const minRating =
    ratingParam === '3' || ratingParam === '4' || ratingParam === '5' ? Number(ratingParam) : null
  return {
    query: params.get('q') ?? '',
    verdict,
    cuisine: params.get('cuisine') ?? 'all',
    category,
    city: params.get('city') ?? '',
    state: params.get('state') ?? '',
    mineOnly: params.get('mine') === '1' || params.get('mine') === 'true',
    sort,
    minRating,
  }
}

export function emptySearchState(): SearchState {
  return {
    query: '',
    verdict: 'all',
    cuisine: 'all',
    category: 'all',
    city: '',
    state: '',
    mineOnly: false,
    sort: 'recent',
    minRating: null,
  }
}

export function isDirectoryMode(state: SearchState): boolean {
  return (
    !state.query.trim() &&
    state.verdict === 'all' &&
    state.cuisine === 'all' &&
    state.category === 'all' &&
    !state.city.trim() &&
    !state.state.trim() &&
    !state.mineOnly &&
    state.minRating == null
  )
}

function restaurantById(restaurants: Restaurant[], id: string): Restaurant | undefined {
  return restaurants.find((restaurant) => restaurant.id === id)
}

function dishMatches(
  dish: DishEntry,
  restaurants: Restaurant[],
  state: SearchState,
  userId?: string,
): boolean {
  if (state.mineOnly && userId && dish.userId !== userId) return false
  const restaurant = dish.restaurant ?? restaurantById(restaurants, dish.restaurantId)
  if (state.verdict === 'must' && !dish.mustOrderAgain) return false
  if (state.verdict !== 'all' && state.verdict !== 'must' && dish.verdict !== state.verdict) return false
  if (state.category !== 'all' && dish.category !== state.category) return false
  if (state.minRating != null && (dish.rating == null || dish.rating < state.minRating)) return false
  if (state.cuisine !== 'all' && (restaurant?.cuisine ?? '').toLowerCase() !== state.cuisine.toLowerCase()) return false
  if (restaurant && !matchesCityState(restaurant, state.city, state.state)) return false
  if (!restaurant && (state.city.trim() || state.state.trim())) return false
  const query = state.query.trim().toLowerCase()
  if (!query) return true
  const blob = [
    dish.dishName,
    dish.notes,
    restaurant?.name,
    restaurant?.cuisine,
    restaurant?.neighborhood,
    restaurant ? formatCityState(restaurant.city, restaurant.state) : '',
    restaurant?.city,
    restaurant?.state,
    dish.author?.displayName,
    dish.author?.handle,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return blob.includes(query)
}

function restaurantMatches(restaurant: Restaurant, state: SearchState): boolean {
  if (state.mineOnly) return false
  if (state.cuisine !== 'all' && restaurant.cuisine.toLowerCase() !== state.cuisine.toLowerCase()) return false
  if (!matchesCityState(restaurant, state.city, state.state)) return false
  const query = state.query.trim().toLowerCase()
  if (!query) {
    if (state.verdict !== 'all' || state.category !== 'all' || state.minRating != null) return false
    return state.cuisine !== 'all' || Boolean(state.city.trim() || state.state.trim())
  }
  return `${restaurant.name} ${restaurant.cuisine} ${restaurant.neighborhood} ${formatCityState(restaurant.city, restaurant.state)} ${restaurant.city} ${restaurant.state} ${restaurant.notes}`
    .toLowerCase()
    .includes(query)
}

function latestActivityByRestaurant(restaurants: Restaurant[], dishes: DishEntry[]): Map<string, string> {
  const latest = new Map<string, string>()
  for (const restaurant of restaurants) latest.set(restaurant.id, restaurant.updatedAt)
  for (const dish of dishes) {
    const current = latest.get(dish.restaurantId)
    if (!current || dish.updatedAt > current) latest.set(dish.restaurantId, dish.updatedAt)
  }
  return latest
}

function restaurantName(dish: DishEntry, restaurants: Restaurant[]): string {
  return dish.restaurant?.name ?? restaurantById(restaurants, dish.restaurantId)?.name ?? ''
}

export function sortDishes(dishes: DishEntry[], sort: DishSort, restaurants: Restaurant[]): DishEntry[] {
  const list = [...dishes]
  list.sort((a, b) => {
    if (sort === 'rating') {
      const ar = a.rating ?? -1
      const br = b.rating ?? -1
      return br - ar || b.triedAt.localeCompare(a.triedAt) || a.dishName.localeCompare(b.dishName)
    }
    if (sort === 'name') {
      return a.dishName.localeCompare(b.dishName) || restaurantName(a, restaurants).localeCompare(restaurantName(b, restaurants))
    }
    if (sort === 'restaurant') {
      return (
        restaurantName(a, restaurants).localeCompare(restaurantName(b, restaurants)) ||
        a.dishName.localeCompare(b.dishName)
      )
    }
    // recent: triedAt desc, then updatedAt
    return b.triedAt.localeCompare(a.triedAt) || b.updatedAt.localeCompare(a.updatedAt) || a.dishName.localeCompare(b.dishName)
  })
  return list
}

export function searchFood(
  state: SearchState,
  restaurants: Restaurant[],
  dishes: DishEntry[],
  userId?: string,
) {
  if (isDirectoryMode(state)) {
    const latest = latestActivityByRestaurant(restaurants, dishes)
    return {
      directory: true,
      dishes: [] as DishEntry[],
      restaurants: [...restaurants].sort((a, b) => (latest.get(b.id) ?? b.updatedAt).localeCompare(latest.get(a.id) ?? a.updatedAt)),
    }
  }
  const matchedDishes = sortDishes(
    dishes.filter((dish) => dishMatches(dish, restaurants, state, userId)),
    state.sort,
    restaurants,
  )
  return {
    directory: false,
    dishes: matchedDishes,
    restaurants: restaurants.filter((restaurant) => restaurantMatches(restaurant, state)),
  }
}

export function cuisineOptions(restaurants: Restaurant[]): string[] {
  const seen = new Map<string, string>()
  for (const restaurant of restaurants) {
    const cuisine = restaurant.cuisine.trim()
    if (!cuisine) continue
    const key = cuisine.toLowerCase()
    if (!seen.has(key)) seen.set(key, cuisine)
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

export function restaurantBlurb(restaurantId: string, dishes: DishEntry[], userId: string): string {
  const here = dishes.filter((dish) => dish.restaurantId === restaurantId)
  const mine = here.filter((dish) => dish.userId === userId)
  const bits: string[] = []
  const loved = mine.filter((dish) => dish.verdict === 'loved').length
  const must = mine.filter((dish) => dish.mustOrderAgain).length
  if (loved) bits.push(`You loved ${loved}`)
  else if (mine.length) bits.push(`You logged ${mine.length}`)
  if (must) bits.push(`${must} must-order`)
  const names = [
    ...new Set(
      here
        .filter((dish) => dish.userId !== userId && dish.verdict === 'loved')
        .map((dish) => dish.author?.displayName.split(' ')[0])
        .filter((name): name is string => Boolean(name)),
    ),
  ]
  if (names.length) bits.push(`${names.slice(0, 2).join(' & ')} loved it here`)
  return bits.join(' · ') || 'No dishes logged yet'
}

export function isOnWantList(
  wantToTry: { restaurantId: string; dishName: string; recommendationId?: string | null }[],
  item: { restaurantId: string; dishName: string; id?: string },
): boolean {
  return wantToTry.some(
    (entry) =>
      (item.id && entry.recommendationId === item.id) ||
      (entry.restaurantId === item.restaurantId &&
        entry.dishName.trim().toLowerCase() === item.dishName.trim().toLowerCase()),
  )
}
