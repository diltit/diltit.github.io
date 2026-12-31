import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { DishCard } from '../components/DishCard'
import { RestaurantForm } from '../components/Forms'
import { Modal } from '../components/Modal'
import { Avatar } from '../components/Avatar'
import { Chip, EmptyState } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { CATEGORIES, US_STATES, VERDICTS } from '../lib/constants'
import { restaurantMeta } from '../lib/format'
import { indexDishesByRestaurant } from '../lib/dishesByRestaurant'
import {
  cuisineOptions,
  emptySearchState,
  isDirectoryMode,
  restaurantBlurb,
  searchFood,
  searchStateFromParams,
  type DishSort,
  type SearchState,
} from '../lib/search'
import { usePageTitle } from '../lib/usePageTitle'
import type { PublicProfile, RestaurantInput } from '../types'

const SORT_OPTIONS: { id: DishSort; label: string }[] = [
  { id: 'recent', label: 'Recently tried' },
  { id: 'rating', label: 'Highest rated' },
  { id: 'name', label: 'Dish name' },
  { id: 'restaurant', label: 'Restaurant' },
]

export function RestaurantsPage() {
  const { user } = useAuth()
  const data = useData()
  const toast = useToast()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const paramKey = params.toString()
  const [filters, setFilters] = useState<SearchState>(() => searchStateFromParams(params))
  const [adding, setAdding] = useState(false)
  const [autoFind, setAutoFind] = useState(false)
  usePageTitle('Restaurants')

  useEffect(() => {
    setFilters(searchStateFromParams(new URLSearchParams(paramKey)))
  }, [paramKey])

  const results = useMemo(
    () => searchFood(filters, data.restaurants, data.dishes, user?.id),
    [filters, data.restaurants, data.dishes, user?.id],
  )
  const cuisines = useMemo(() => cuisineOptions(data.restaurants), [data.restaurants])
  const dishesByRestaurant = useMemo(() => indexDishesByRestaurant(data.dishes), [data.dishes])
  const showDishFilters = filters.mineOnly || !isDirectoryMode(filters)

  if (!user) return null
  if (!data.loaded) return <p className="text-muted">Loading your notebook…</p>

  async function onCreate(input: RestaurantInput) {
    const saved = await data.saveRestaurant(input)
    toast('Restaurant added')
    setAdding(false)
    navigate(`/restaurants/${saved.id}`)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-3xl sm:text-4xl">Restaurants</h1>
          <p className="mt-1 text-sm text-muted">
            {filters.mineOnly
              ? 'Find a dish you already logged — by name, place, city, or rating.'
              : 'Search a place or a dish while you’re still at the table.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 sm:shrink-0">
          <button
            type="button"
            className="btn-secondary"
            data-testid="restaurants-find-me"
            onClick={() => {
              setAutoFind(true)
              setAdding(true)
            }}
          >
            Find Me
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setAutoFind(false)
              setAdding(true)
            }}
          >
            Add restaurant
          </button>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" data-testid="dish-scope-filters">
        <Chip pressed={!filters.mineOnly} onClick={() => setFilters((current) => ({ ...current, mineOnly: false }))}>
          Places & dishes
        </Chip>
        <Chip
          pressed={filters.mineOnly}
          onClick={() => setFilters((current) => ({ ...current, mineOnly: true, sort: current.sort === 'recent' ? 'recent' : current.sort }))}
        >
          My dishes
        </Chip>
      </div>

      <label className="sr-only" htmlFor="place-search">
        {filters.mineOnly ? 'Search your dishes' : 'Search restaurants and dishes'}
      </label>
      <input
        id="place-search"
        className="field"
        value={filters.query}
        data-testid="dish-search"
        onChange={(event) => setFilters((current) => ({ ...current, query: event.target.value }))}
        placeholder={filters.mineOnly ? 'Search your dishes or restaurants…' : 'Search dishes, places, cities…'}
      />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="block">
          <span className="sr-only">Filter by city</span>
          <input
            className="field"
            value={filters.city}
            data-testid="city-filter"
            placeholder="City"
            onChange={(event) => setFilters((current) => ({ ...current, city: event.target.value }))}
          />
        </label>
        <label className="block">
          <span className="sr-only">Filter by state</span>
          <select
            className="field"
            value={filters.state}
            data-testid="state-filter"
            aria-label="Filter by state"
            onChange={(event) => setFilters((current) => ({ ...current, state: event.target.value }))}
          >
            <option value="">All states</option>
            {US_STATES.map((item) => (
              <option key={item.code} value={item.code}>
                {item.code} — {item.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        <Chip pressed={filters.verdict === 'all'} onClick={() => setFilters((current) => ({ ...current, verdict: 'all' }))}>
          All
        </Chip>
        {VERDICTS.map((verdict) => (
          <Chip
            key={verdict.id}
            pressed={filters.verdict === verdict.id}
            onClick={() => setFilters((current) => ({ ...current, verdict: verdict.id }))}
          >
            {verdict.label}
          </Chip>
        ))}
        <Chip pressed={filters.verdict === 'must'} onClick={() => setFilters((current) => ({ ...current, verdict: 'must' }))}>
          Must order
        </Chip>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" data-testid="rating-filters">
        <Chip pressed={filters.minRating == null} onClick={() => setFilters((current) => ({ ...current, minRating: null }))}>
          Any rating
        </Chip>
        {[5, 4, 3].map((rating) => (
          <Chip
            key={rating}
            pressed={filters.minRating === rating}
            onClick={() => setFilters((current) => ({ ...current, minRating: rating }))}
          >
            {rating}+ stars
          </Chip>
        ))}
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        <Chip pressed={filters.category === 'all'} onClick={() => setFilters((current) => ({ ...current, category: 'all' }))}>
          Any course
        </Chip>
        {CATEGORIES.map((category) => (
          <Chip
            key={category.id}
            pressed={filters.category === category.id}
            onClick={() => setFilters((current) => ({ ...current, category: category.id }))}
          >
            {category.label}
          </Chip>
        ))}
      </div>

      {cuisines.length > 0 ? (
        <div className="flex gap-2 overflow-x-auto pb-1">
          <Chip pressed={filters.cuisine === 'all'} onClick={() => setFilters((current) => ({ ...current, cuisine: 'all' }))}>
            All cuisines
          </Chip>
          {cuisines.map((cuisine) => (
            <Chip
              key={cuisine}
              pressed={filters.cuisine.toLowerCase() === cuisine.toLowerCase()}
              onClick={() => setFilters((current) => ({ ...current, cuisine }))}
            >
              {cuisine}
            </Chip>
          ))}
        </div>
      ) : null}

      {showDishFilters ? (
        <label className="block max-w-xs">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">Sort dishes</span>
          <select
            className="field"
            data-testid="dish-sort"
            aria-label="Sort dishes"
            value={filters.sort}
            onChange={(event) => setFilters((current) => ({ ...current, sort: event.target.value as DishSort }))}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {!isDirectoryMode(filters) ? (
        <button type="button" className="text-sm font-semibold text-ember" onClick={() => setFilters(emptySearchState())}>
          Clear filters
        </button>
      ) : null}

      {results.directory && results.restaurants.length === 0 ? (
        <EmptyState
          title="No places yet."
          body="Add the first spot you want to remember. A name is enough — cuisine and city can wait."
          action={
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setAutoFind(false)
                setAdding(true)
              }}
            >
              Add restaurant
            </button>
          }
        />
      ) : null}

      {!results.directory && results.dishes.length === 0 && results.restaurants.length === 0 ? (
        <EmptyState
          title="Nothing matches."
          body={filters.mineOnly ? 'Try another dish name, city, or clear a filter.' : 'Try a dish name, a city, or clear a filter.'}
        />
      ) : null}

      {!results.directory && results.dishes.length > 0 ? (
        <section className="space-y-3" data-testid="dish-results">
          <h2>{filters.mineOnly ? 'Your dishes' : 'Dishes'}</h2>
          {results.dishes.map((dish) => (
            <DishCard key={dish.id} dish={dish} showAuthor={!filters.mineOnly} showRestaurant />
          ))}
        </section>
      ) : null}

      {results.restaurants.length > 0 ? (
        <section className="space-y-3">
          {!results.directory ? <h2>Places</h2> : null}
          {results.restaurants.map((restaurant) => {
            const people = uniquePeople((dishesByRestaurant.get(restaurant.id) ?? []).map((dish) => dish.author))
            return (
              <Link key={restaurant.id} to={`/restaurants/${restaurant.id}`} className="card block px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xl">{restaurant.name}</h3>
                    <p className="mt-1 text-sm text-muted">{restaurantMeta(restaurant)}</p>
                    <p className="mt-2 text-sm">{restaurantBlurb(restaurant.id, dishesByRestaurant.get(restaurant.id) ?? [], user.id)}</p>
                  </div>
                  {people.length > 0 ? (
                    <div className="flex -space-x-2">
                      {people.slice(0, 3).map((person) => (
                        <Avatar key={person.id} name={person.displayName} color={person.avatarColor} src={person.avatarUrl} size="sm" className="ring-2 ring-cream" />
                      ))}
                    </div>
                  ) : null}
                </div>
              </Link>
            )
          })}
        </section>
      ) : null}

      {adding ? (
        <Modal
          title="Add a restaurant"
          onClose={() => {
            setAdding(false)
            setAutoFind(false)
          }}
        >
          <RestaurantForm
            restaurants={data.restaurants}
            autoFind={autoFind}
            onCancel={() => {
              setAdding(false)
              setAutoFind(false)
            }}
            onSubmit={onCreate}
          />
        </Modal>
      ) : null}
    </div>
  )
}

function uniquePeople(people: Array<PublicProfile | undefined>): PublicProfile[] {
  const seen = new Map<string, PublicProfile>()
  for (const person of people) {
    if (person && !seen.has(person.id)) seen.set(person.id, person)
  }
  return [...seen.values()]
}
