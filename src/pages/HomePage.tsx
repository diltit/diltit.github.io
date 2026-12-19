import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { firstName, formatDate, formatLongDate } from '../lib/format'
import { usePageTitle } from '../lib/usePageTitle'
import type { DishEntry } from '../types'
import { EmptyState, SectionHeading } from '../components/ui'
import { VerdictBadge } from '../components/VerdictBadge'

export function HomePage() {
  const { user } = useAuth()
  const { loaded, dishes, wantToTry, restaurants } = useData()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  usePageTitle()

  if (!user) return null
  if (!loaded) return <p className="text-muted">Loading your notebook…</p>

  const mine = dishes.filter((dish) => dish.userId === user.id)
  const mustOrder = mine.filter((dish) => dish.mustOrderAgain)
  const loved = dishes.filter((dish) => dish.verdict === 'loved').length
  const must = dishes.filter((dish) => dish.mustOrderAgain).length
  const friendLoved = dishes.filter((dish) => dish.userId !== user.id && dish.verdict === 'loved').slice(0, 3)
  const recent = mine.slice(0, 4)
  const empty = mine.length === 0 && wantToTry.length === 0 && friendLoved.length === 0

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm font-medium text-muted">{formatLongDate()}</p>
        <h1 className="mt-1">Hey, {firstName(user.displayName)}.</h1>
        <p className="mt-2 max-w-md text-muted">What do you want to remember from the table?</p>
        <p className="mt-1 font-serif text-sm italic text-clay">Never forget a great bite.</p>
        <form
          className="mt-5 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            navigate(`/restaurants?q=${encodeURIComponent(query.trim())}`)
          }}
        >
          <label className="sr-only" htmlFor="home-search">
            Search restaurants and dishes
          </label>
          <input
            id="home-search"
            className="field"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Try clam pie, Thai, Austin…"
          />
          <button type="submit" className="btn-primary shrink-0">
            Search
          </button>
        </form>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Stat to="/restaurants?verdict=loved" value={loved} label="Loved" />
        <Stat to="/restaurants?verdict=must" value={must} label="Must order" />
        <Stat to="/recommendations?tab=want" value={wantToTry.length} label="To try" />
      </div>

      {empty ? (
        <EmptyState
          title="Nothing logged yet."
          body="Add a restaurant, then the dish you actually ordered. Friends’ favorites show up here once you’re connected."
          action={
            <Link to="/restaurants" className="btn-primary">
              Add a restaurant
            </Link>
          }
        />
      ) : null}

      {mustOrder.length > 0 ? (
        <section>
          <SectionHeading title="Order these again" />
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {mustOrder.map((dish) => (
              <Link key={dish.id} to={`/restaurants/${dish.restaurantId}`} className="card w-56 shrink-0 snap-start p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">{dish.restaurant?.name ?? 'Restaurant'}</p>
                <p className="mt-2 font-serif text-xl leading-snug">{dish.dishName}</p>
                <div className="mt-3">
                  <VerdictBadge verdict={dish.verdict} />
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {wantToTry.length > 0 ? (
        <section>
          <SectionHeading
            title="On deck"
            action={
              <Link to="/recommendations?tab=want" className="text-sm font-semibold text-ember">
                See all
              </Link>
            }
          />
          <div className="space-y-2">
            {wantToTry.slice(0, 3).map((item) => (
              <Link key={item.id} to={`/restaurants/${item.restaurantId}`} className="card block px-4 py-3">
                <span className="block font-semibold">{item.dishName}</span>
                <span className="text-sm text-muted">{item.restaurant?.name ?? 'Restaurant'}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {friendLoved.length > 0 ? (
        <section>
          <SectionHeading title="Friends loved" />
          <div className="space-y-2">
            {friendLoved.map((dish) => (
              <DishLine key={dish.id} dish={dish} showAuthor />
            ))}
          </div>
        </section>
      ) : null}

      {recent.length > 0 ? (
        <section>
          <SectionHeading
            title="Recently logged"
            action={
              restaurants.length > 0 ? (
                <Link to="/restaurants" className="text-sm font-semibold text-ember">
                  All places
                </Link>
              ) : null
            }
          />
          <div className="space-y-2">
            {recent.map((dish) => (
              <DishLine key={dish.id} dish={dish} showDate />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function Stat({ to, value, label }: { to: string; value: number; label: string }) {
  return (
    <Link to={to} className="card px-2 py-3 text-center">
      <span className="block font-serif text-2xl">{value}</span>
      <span className="text-xs text-muted">{label}</span>
    </Link>
  )
}

function DishLine({ dish, showDate = false, showAuthor = false }: { dish: DishEntry; showDate?: boolean; showAuthor?: boolean }) {
  return (
    <Link to={`/restaurants/${dish.restaurantId}`} className="card flex items-center justify-between gap-3 px-4 py-3">
      <span className="min-w-0">
        <span className="block truncate font-semibold">{dish.dishName}</span>
        <span className="block truncate text-sm text-muted">
          {showAuthor && dish.author ? `${dish.author.displayName} · ` : ''}
          {dish.restaurant?.name ?? 'Restaurant'}
          {showDate ? ` · ${formatDate(dish.triedAt)}` : ''}
        </span>
      </span>
      <VerdictBadge verdict={dish.verdict} />
    </Link>
  )
}
