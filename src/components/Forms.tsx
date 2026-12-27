import { Star } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CATEGORIES, US_STATES, VERDICTS } from '../lib/constants'
import { messageFrom } from '../lib/errors'
import { cx, todayISODate } from '../lib/format'
import type { DishEntry, DishInput, GroupRecommendationInput, PublicProfile, RecommendationInput, Restaurant, RestaurantInput } from '../types'
import { sameRestaurantPlace } from '../lib/restaurants'
import { FindMePicker } from './FindMePicker'
import { Field, FormError } from './ui'

export function RestaurantForm({
  initial,
  restaurants,
  onSubmit,
  onCancel,
  autoFind = false,
}: {
  initial?: Restaurant
  restaurants: Restaurant[]
  onSubmit: (input: RestaurantInput) => Promise<void>
  onCancel: () => void
  autoFind?: boolean
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [cuisine, setCuisine] = useState(initial?.cuisine ?? '')
  const [city, setCity] = useState(initial?.city ?? '')
  const [stateCode, setStateCode] = useState(initial?.state ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [latitude, setLatitude] = useState<number | null>(initial?.latitude ?? null)
  const [longitude, setLongitude] = useState<number | null>(initial?.longitude ?? null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const exact = restaurants.find(
    (restaurant) =>
      restaurant.id !== initial?.id &&
      Boolean(name.trim()) &&
      sameRestaurantPlace(restaurant, { name, city, state: stateCode }),
  )

  return (
    <form
      className="sheet-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (exact) return
        setSaving(true)
        setError(null)
        void onSubmit({ name, cuisine, city, state: stateCode, notes, latitude, longitude })
          .catch((caught: unknown) => setError(messageFrom(caught)))
          .finally(() => setSaving(false))
      }}
    >
      <div className="sheet-body">
      {!initial ? (
        <FindMePicker
          autoStart={autoFind}
          onPick={(spot) => {
            setName(spot.name)
            if (spot.cuisine) setCuisine(spot.cuisine)
            if (spot.city) setCity(spot.city)
            if (spot.state) setStateCode(spot.state)
            setLatitude(spot.latitude)
            setLongitude(spot.longitude)
          }}
        />
      ) : null}
      <Field label="Name">
        <input className="field" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required autoFocus placeholder="Osteria Mare" />
      </Field>
      {exact ? (
        <p className="text-sm text-muted">
          <Link className="font-semibold text-ember underline" to={`/restaurants/${exact.id}`}>
            {exact.name}
          </Link>{' '}
          is already here.
        </p>
      ) : null}
      <Field label="Cuisine">
        <input className="field" value={cuisine} onChange={(event) => setCuisine(event.target.value)} maxLength={40} placeholder="Thai, pizza, seafood…" />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_7.5rem]">
        <Field label="City" hint="Shown with the state, like Austin, TX.">
          <input className="field" value={city} onChange={(event) => setCity(event.target.value)} maxLength={80} placeholder="Austin" data-testid="restaurant-city" />
        </Field>
        <Field label="State">
          <select className="field" value={stateCode} onChange={(event) => setStateCode(event.target.value)} data-testid="restaurant-state">
            <option value="">—</option>
            {stateCode && !US_STATES.some((item) => item.code === stateCode) ? <option value={stateCode}>{stateCode}</option> : null}
            {US_STATES.map((item) => (
              <option key={item.code} value={item.code}>
                {item.code}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {initial?.neighborhood && !initial.city && !initial.state ? (
        <p className="text-sm text-muted">Older neighborhood note: {initial.neighborhood}. Add a city and state when you know them.</p>
      ) : null}
      {latitude != null && longitude != null ? (
        <p className="text-xs text-muted" data-testid="saved-coords">
          Saved pin · {latitude.toFixed(4)}, {longitude.toFixed(4)}
        </p>
      ) : null}
      <Field label="Shared note" hint="Everyone can read this. Keep personal opinions on the dish.">
        <textarea className="field min-h-24 resize-y" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} placeholder="Cash only, ask for the patio…" />
      </Field>
      <FormError message={error} />
      </div>
      <div className="sheet-actions">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={saving || Boolean(exact)}>
          {saving ? 'Saving…' : 'Save restaurant'}
        </button>
      </div>
    </form>
  )
}

export function DishForm({
  restaurantId,
  restaurantName,
  suggestions,
  initial,
  onSubmit,
  onCancel,
}: {
  restaurantId: string
  restaurantName: string
  suggestions: string[]
  initial?: DishEntry
  onSubmit: (input: DishInput) => Promise<void>
  onCancel: () => void
}) {
  const [dishName, setDishName] = useState(initial?.dishName ?? '')
  const [category, setCategory] = useState<DishInput['category']>(initial?.category ?? 'main')
  const [verdict, setVerdict] = useState<DishInput['verdict'] | null>(initial?.verdict ?? null)
  const [rating, setRating] = useState<number | null>(initial?.rating ?? null)
  const [mustOrderAgain, setMustOrderAgain] = useState(initial?.mustOrderAgain ?? false)
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [triedAt, setTriedAt] = useState(initial?.triedAt ?? todayISODate())
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  function submit() {
    if (!verdict) {
      setError('Pick a verdict — loved it, liked it, or skip it.')
      return
    }
    setSaving(true)
    setError(null)
    void onSubmit({
      restaurantId,
      dishName,
      category,
      verdict,
      rating,
      mustOrderAgain,
      notes,
      triedAt,
    })
      .catch((caught: unknown) => setError(messageFrom(caught)))
      .finally(() => setSaving(false))
  }

  return (
    <form
      className="sheet-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="sheet-body">
      <p className="text-sm text-muted">
        At <span className="font-medium text-ink">{restaurantName}</span>
      </p>
      <Field label="Dish">
        <input
          className="field"
          value={dishName}
          onChange={(event) => setDishName(event.target.value)}
          maxLength={80}
          autoFocus
          placeholder="What did you actually order?"
        />
      </Field>
      {suggestions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((suggestion) => (
            <button key={suggestion} type="button" className="chip" onClick={() => setDishName(suggestion)}>
              {suggestion}
            </button>
          ))}
        </div>
      ) : null}
      <div>
        <span className="mb-1.5 block text-sm font-medium">Category</span>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((item) => (
            <button key={item.id} type="button" className={cx('chip', category === item.id && 'chip-on')} aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-medium">Did you like it?</span>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Did you like it?">
          {VERDICTS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={verdict === item.id}
              onClick={() => setVerdict(item.id)}
              className={cx(
                'min-h-11 rounded-2xl border px-2 text-sm font-semibold',
                verdict === item.id ? verdictClass(item.id) : 'border-line bg-white text-ink',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-medium">Rating, optional</span>
        <div className="flex items-center gap-1" role="group" aria-label="Rating, optional">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              aria-label={rating === value ? `Clear ${value} star rating` : `Rate ${value} out of 5`}
              aria-pressed={rating !== null && value <= rating}
              className="rounded-full p-1.5"
              onClick={() => setRating(rating === value ? null : value)}
            >
              <Star size={22} className={rating !== null && value <= rating ? 'text-gold' : 'text-line'} fill={rating !== null && value <= rating ? 'currentColor' : 'none'} />
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        aria-pressed={mustOrderAgain}
        onClick={() => setMustOrderAgain((value) => !value)}
        className={cx(
          'flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left',
          mustOrderAgain ? 'border-gold bg-goldSoft' : 'border-line bg-white',
        )}
      >
        <span>
          <span className="block font-semibold">Must order again</span>
          <span className="block text-sm text-muted">The one you’d send someone back for.</span>
        </span>
        <span className={cx('rounded-full px-3 py-1 text-xs font-semibold', mustOrderAgain ? 'bg-gold text-white' : 'bg-line text-muted')}>
          {mustOrderAgain ? 'Yes' : 'No'}
        </span>
      </button>
      <Field label="Notes" hint="Modifications, heat level, what to drink with it.">
        <textarea className="field min-h-24 resize-y" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} placeholder="Ask for medium. Get the chili oil." />
      </Field>
      <Field label="Date tried">
        <input className="field" type="date" value={triedAt} max={todayISODate()} onChange={(event) => setTriedAt(event.target.value)} />
      </Field>
      <FormError message={error} />
      </div>
      <div className="sheet-actions">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save dish'}
        </button>
      </div>
    </form>
  )
}

function verdictClass(verdict: DishInput['verdict']): string {
  if (verdict === 'loved') return 'border-ember bg-ember text-white'
  if (verdict === 'liked') return 'border-sage bg-sage text-white'
  return 'border-clay bg-clay text-white'
}

export function RecommendForm({
  friends,
  groups = [],
  restaurantId,
  restaurantName,
  suggestions,
  initialDishName = '',
  initialDishId = null,
  onSubmit,
  onSubmitGroup,
  onCancel,
}: {
  friends: PublicProfile[]
  groups?: { id: string; name: string }[]
  restaurantId: string
  restaurantName: string
  suggestions: string[]
  initialDishName?: string
  initialDishId?: string | null
  onSubmit: (input: RecommendationInput) => Promise<void>
  onSubmitGroup?: (input: GroupRecommendationInput) => Promise<void>
  onCancel: () => void
}) {
  const destinations = [
    ...friends.map((friend) => ({ value: `friend:${friend.id}`, label: `${friend.displayName} (@${friend.handle})` })),
    ...groups.map((group) => ({ value: `group:${group.id}`, label: `${group.name} (group)` })),
  ]
  const [destination, setDestination] = useState(destinations[0]?.value ?? '')
  const [dishName, setDishName] = useState(initialDishName)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  if (destinations.length === 0) {
    return (
      <>
        <div className="sheet-body">
          <p className="text-sm leading-relaxed text-muted">Add a friend before you recommend a dish. They’ll need to accept.</p>
        </div>
        <div className="sheet-actions">
          <button type="button" className="btn-secondary" onClick={onCancel}>
            Close
          </button>
          <Link to="/friends" className="btn-primary">
            Find friends
          </Link>
        </div>
      </>
    )
  }

  return (
    <form
      className="sheet-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        setSaving(true)
        setError(null)
        const dishEntryId =
          initialDishId && dishName.trim().toLowerCase() === initialDishName.trim().toLowerCase() ? initialDishId : null
        const action = destination.startsWith('group:')
          ? onSubmitGroup?.({
              groupId: destination.slice('group:'.length),
              restaurantId,
              dishName,
              note,
              dishEntryId,
            }) ?? Promise.reject(new Error('Pick a group you belong to.'))
          : onSubmit({
              toUserId: destination.slice('friend:'.length),
              restaurantId,
              dishName,
              note,
              dishEntryId,
            })
        void action.catch((caught: unknown) => setError(messageFrom(caught))).finally(() => setSaving(false))
      }}
    >
      <div className="sheet-body">
      <p className="text-sm text-muted">
        At <span className="font-medium text-ink">{restaurantName}</span>
      </p>
      <Field label="Send to">
        <select id="rec-friend" className="field" value={destination} onChange={(event) => setDestination(event.target.value)}>
          {friends.length > 0 ? (
            <optgroup label="Friends">
              {friends.map((friend) => (
                <option key={friend.id} value={`friend:${friend.id}`}>
                  {friend.displayName} (@{friend.handle})
                </option>
              ))}
            </optgroup>
          ) : null}
          {groups.length > 0 ? (
            <optgroup label="Groups">
              {groups.map((group) => (
                <option key={group.id} value={`group:${group.id}`}>
                  {group.name}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </Field>
      <Field label="Dish">
        <input className="field" value={dishName} onChange={(event) => setDishName(event.target.value)} maxLength={80} placeholder="The thing they should order" />
      </Field>
      {suggestions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((suggestion) => (
            <button key={suggestion} type="button" className="chip" onClick={() => setDishName(suggestion)}>
              {suggestion}
            </button>
          ))}
        </div>
      ) : null}
      <Field label="Note" hint="One useful detail beats a long review.">
        <textarea className="field min-h-24 resize-y" value={note} onChange={(event) => setNote(event.target.value)} maxLength={280} placeholder="Get the pickle salad with it." />
      </Field>
      <FormError message={error} />
      </div>
      <div className="sheet-actions">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? 'Sending…' : 'Send recommendation'}
        </button>
      </div>
    </form>
  )
}
