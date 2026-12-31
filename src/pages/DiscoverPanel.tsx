import { MapPin } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { PersonName } from '../components/RankBadge'
import { Modal } from '../components/Modal'
import { Chip, EmptyState, Field, FormError } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { US_STATES } from '../lib/constants'
import { demoMode } from '../lib/config'
import { buildDiscoverFeed, discoverHasCityMatch, filterDiscoverFeed, filterTripFeed } from '../lib/discover'
import { messageFrom } from '../lib/errors'
import { formatCityState, restaurantWhere } from '../lib/format'
import { DEMO_NEAR_ME, detectCurrentPlace, type ResolvedPlace } from '../lib/location'
import { isOnWantList } from '../lib/search'
import type { DiscoverEndorsement, DiscoverScope } from '../lib/discover'

type DiscoverMode = 'explore' | 'trip'

export function DiscoverPanel() {
  const { user } = useAuth()
  const data = useData()
  const toast = useToast()
  const [mode, setMode] = useState<DiscoverMode>('explore')
  const [scope, setScope] = useState<DiscoverScope>('all')
  const [city, setCity] = useState('')
  const [stateCode, setStateCode] = useState('')
  const [place, setPlace] = useState<ResolvedPlace | null>(null)
  const [locationNote, setLocationNote] = useState<string | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerCity, setPickerCity] = useState('')
  const [pickerState, setPickerState] = useState('')
  const locateSeq = useRef(0)
  const locateAbort = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      locateAbort.current?.abort()
    }
  }, [])

  const feed = useMemo(
    () =>
      user
        ? buildDiscoverFeed(
            {
              restaurants: data.restaurants,
              dishes: data.dishes,
              friendships: data.friendships,
              recommendations: data.recommendations,
              wantToTry: data.wantToTry,
              groups: data.groups,
              groupMembers: data.groupMembers,
              groupRecommendations: data.groupRecommendations,
              notifications: [],
            },
            user.id,
            data.friends,
            data.myGroups,
          )
        : [],
    [
      data.restaurants,
      data.dishes,
      data.friendships,
      data.recommendations,
      data.wantToTry,
      data.groups,
      data.groupMembers,
      data.groupRecommendations,
      data.friends,
      data.myGroups,
      user,
    ],
  )

  const cityMatch = discoverHasCityMatch(feed, city, stateCode)
  const fallbackToState = Boolean(mode === 'explore' && place && city.trim() && stateCode && !cityMatch)
  const effectiveCity = fallbackToState ? '' : city
  const hasDestination = Boolean(city.trim() || stateCode)
  const results = useMemo(() => {
    if (mode === 'trip') {
      if (!hasDestination) return []
      return filterTripFeed(feed, scope, city, stateCode)
    }
    return filterDiscoverFeed(feed, scope, effectiveCity, stateCode)
  }, [mode, feed, scope, effectiveCity, city, stateCode, hasDestination])

  if (!user) return null

  function applyPlace(next: ResolvedPlace, note?: string) {
    setPlace(next)
    setCity(next.city)
    setStateCode(next.state)
    setLocationNote(note ?? null)
    setLocationError(null)
  }

  function clearLocation() {
    locateAbort.current?.abort()
    locateSeq.current += 1
    setLocating(false)
    setPlace(null)
    setCity('')
    setStateCode('')
    setLocationNote(null)
    setLocationError(null)
  }

  async function onNearMe() {
    locateAbort.current?.abort()
    const controller = new AbortController()
    locateAbort.current = controller
    const seq = ++locateSeq.current
    setLocating(true)
    setLocationError(null)
    try {
      const detected = await detectCurrentPlace(controller.signal)
      if (seq !== locateSeq.current) return
      const hasCity = discoverHasCityMatch(feed, detected.city, detected.state)
      applyPlace(
        detected,
        hasCity
          ? `Showing places near ${detected.label}.`
          : detected.state
            ? `No exact city match for ${detected.label}. Showing ${detected.state} instead.`
            : `Showing places near ${detected.label}.`,
      )
    } catch (caught) {
      if (seq !== locateSeq.current) return
      const message = messageFrom(caught)
      if (demoMode) {
        const hasCity = discoverHasCityMatch(feed, DEMO_NEAR_ME.city, DEMO_NEAR_ME.state)
        applyPlace(
          DEMO_NEAR_ME,
          hasCity
            ? `Demo Mode used a sample location: ${DEMO_NEAR_ME.label}. ${message}`
            : `Demo Mode used a sample location: ${DEMO_NEAR_ME.label}.`,
        )
      } else {
        setLocationError(message)
        setPickerOpen(true)
      }
    } finally {
      if (seq === locateSeq.current) setLocating(false)
    }
  }

  return (
    <div className="space-y-4" data-testid="discover-panel">
      <p className="text-sm text-muted">
        {mode === 'trip'
          ? 'Plan a trip: pick a city and see the best dishes friends and groups rated highly there.'
          : 'Loved dishes and recommendations from friends and groups, filtered by where you are going.'}
      </p>

      <div className="flex gap-2 overflow-x-auto pb-1" data-testid="discover-mode">
        <Chip
          pressed={mode === 'explore'}
          onClick={() => {
            setMode('explore')
            setLocationNote(null)
          }}
        >
          Explore
        </Chip>
        <Chip
          pressed={mode === 'trip'}
          onClick={() => {
            setMode('trip')
            setPlace(null)
            setLocationNote(null)
            setLocationError(null)
          }}
        >
          Trip
        </Chip>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" data-testid="discover-source-filters">
        <Chip pressed={scope === 'all'} onClick={() => setScope('all')}>
          All
        </Chip>
        <Chip pressed={scope === 'friends'} onClick={() => setScope('friends')}>
          Friends
        </Chip>
        <Chip pressed={scope === 'groups'} onClick={() => setScope('groups')}>
          Groups
        </Chip>
        {data.myGroups.map((group) => (
          <Chip key={group.id} pressed={scope === group.id} onClick={() => setScope(group.id)}>
            {group.name}
          </Chip>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(11rem,14rem)_auto]">
        <label className="block">
          <span className="sr-only">{mode === 'trip' ? 'Trip destination city' : 'Filter Discover by city'}</span>
          <input
            className="field"
            data-testid="discover-city-filter"
            placeholder={mode === 'trip' ? 'Destination city' : 'City'}
            value={city}
            onChange={(event) => {
              locateAbort.current?.abort()
              locateSeq.current += 1
              setLocating(false)
              setCity(event.target.value)
              setPlace(null)
              setLocationNote(null)
            }}
          />
        </label>
        <label className="block">
          <span className="sr-only">{mode === 'trip' ? 'Trip destination state' : 'Filter Discover by state'}</span>
          <select
            className="field"
            data-testid="discover-state-filter"
            aria-label={mode === 'trip' ? 'Trip destination state' : 'Filter Discover by state'}
            value={stateCode}
            onChange={(event) => {
              locateAbort.current?.abort()
              locateSeq.current += 1
              setLocating(false)
              setStateCode(event.target.value)
              setPlace(null)
              setLocationNote(null)
            }}
          >
            <option value="">{mode === 'trip' ? 'Pick a state' : 'All states'}</option>
            {US_STATES.map((item) => (
              <option key={item.code} value={item.code}>
                {item.code} — {item.name}
              </option>
            ))}
          </select>
        </label>
        {mode === 'explore' ? (
          <button type="button" className="btn-secondary" data-testid="near-me" onClick={() => void onNearMe()} disabled={locating}>
            <MapPin size={16} />
            {locating ? 'Finding you…' : 'Near Me'}
          </button>
        ) : (
          <button
            type="button"
            className="btn-secondary"
            data-testid="trip-pick-city"
            onClick={() => {
              setPickerCity(city)
              setPickerState(stateCode)
              setPickerOpen(true)
            }}
          >
            <MapPin size={16} />
            Pick city
          </button>
        )}
      </div>

      {mode === 'explore' && (place || city || stateCode) ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-emberSoft px-3 py-2 text-sm text-ember" data-testid="discover-location-banner">
          <span>
            {locationNote ??
              (fallbackToState
                ? `No exact city match for ${formatCityState(city, stateCode)}. Showing ${stateCode} instead.`
                : `Showing ${formatCityState(city, stateCode) || 'matching places'}.`)}
          </span>
          <button type="button" className="font-semibold underline underline-offset-2" onClick={clearLocation}>
            Clear location
          </button>
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            onClick={() => {
              setPickerCity(city)
              setPickerState(stateCode)
              setPickerOpen(true)
            }}
          >
            Adjust
          </button>
        </div>
      ) : null}

      {mode === 'trip' && hasDestination ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-emberSoft px-3 py-2 text-sm text-ember" data-testid="trip-destination-banner">
          <span>Trip to {formatCityState(city, stateCode) || stateCode || city} — highest-rated picks from people you trust.</span>
          <button type="button" className="font-semibold underline underline-offset-2" onClick={clearLocation}>
            Clear destination
          </button>
        </div>
      ) : null}

      <FormError message={locationError} />

      {mode === 'trip' && !hasDestination ? (
        <EmptyState
          title="Where are you headed?"
          body="Choose a destination city and state to see loved dishes friends and groups already logged there."
        />
      ) : results.length === 0 ? (
        <EmptyState
          title={mode === 'trip' ? 'No trip picks here yet.' : 'Nothing to discover here.'}
          body={
            mode === 'trip'
              ? 'Try another city, or wait until a friend or group loves a dish there.'
              : 'Try another city, clear a filter, or wait until a friend or group logs a dish they loved.'
          }
        />
      ) : (
        <div className="space-y-3">
          {results.map((item) => (
            <article key={item.restaurant.id} className="card px-4 py-4" data-testid={mode === 'trip' ? 'trip-card' : 'discover-card'}>
              <h2 className="text-xl">
                <Link to={`/restaurants/${item.restaurant.id}`} className="text-ember">
                  {item.restaurant.name}
                </Link>
              </h2>
              <p className="mt-1 text-sm text-muted">
                {[item.restaurant.cuisine, restaurantWhere(item.restaurant)].filter(Boolean).join(' · ')}
              </p>
              <ul className="mt-4 space-y-3">
                {item.endorsements.map((endorsement) => {
                  const saved = isOnWantList(data.wantToTry, {
                    restaurantId: item.restaurant.id,
                    dishName: endorsement.dishName,
                  })
                  return (
                    <li key={endorsement.id} className="rounded-2xl bg-paper/80 px-3 py-3">
                      <div className="flex items-start gap-3">
                        <Avatar
                          name={endorsement.person.displayName}
                          color={endorsement.person.avatarColor}
                          src={endorsement.person.avatarUrl}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{endorsement.dishName}</p>
                          <p className="mt-1 text-sm text-muted">
                            <PersonName name={endorsement.person.displayName} rank={endorsement.person.rank} />{' '}
                            {endorsement.kind === 'recommended'
                              ? 'recommended this'
                              : endorsement.kind === 'loved'
                                ? 'loved this'
                                : 'liked this'}
                            {endorsement.rating != null ? ` · ${endorsement.rating}/5` : ''}
                            {endorsement.mustOrderAgain ? ' · must order' : ''}
                            {sourceBadges(endorsement, scope)}
                          </p>
                          {endorsement.note ? <p className="mt-2 text-sm leading-relaxed">“{endorsement.note}”</p> : null}
                          <button
                            type="button"
                            className="btn-ghost mt-1 px-0 text-ember"
                            disabled={saved}
                            onClick={() => {
                              void data
                                .saveWantToTry({
                                  restaurantId: item.restaurant.id,
                                  dishName: endorsement.dishName,
                                  note: endorsement.note,
                                })
                                .then(() => toast('Saved to Want to Try'))
                                .catch((error: unknown) => toast(messageFrom(error)))
                            }}
                          >
                            {saved ? 'On your Want to Try list' : 'Save to Want to Try'}
                          </button>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </article>
          ))}
        </div>
      )}

      {pickerOpen ? (
        <Modal title={mode === 'trip' ? 'Pick a destination' : 'Pick a city'} onClose={() => setPickerOpen(false)}>
          <form
            className="sheet-form"
            onSubmit={(event) => {
              event.preventDefault()
              applyPlace(
                {
                  city: pickerCity.trim(),
                  state: pickerState,
                  label: formatCityState(pickerCity, pickerState),
                  source: 'manual',
                },
                mode === 'trip'
                  ? undefined
                  : `Showing ${formatCityState(pickerCity, pickerState) || 'matching places'}.`,
              )
              setPickerOpen(false)
            }}
          >
            <div className="sheet-body">
              <Field label="City">
                <input className="field" value={pickerCity} onChange={(event) => setPickerCity(event.target.value)} placeholder="Austin" />
              </Field>
              <Field label="State">
                <select className="field" value={pickerState} onChange={(event) => setPickerState(event.target.value)}>
                  <option value="">{mode === 'trip' ? 'Pick a state' : 'All states'}</option>
                  {US_STATES.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.code} — {item.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn-secondary" onClick={() => setPickerOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                {mode === 'trip' ? 'Use this destination' : 'Use this place'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  )
}

function sourceBadges(endorsement: DiscoverEndorsement, scope: DiscoverScope): string {
  const labels: string[] = []
  if (endorsement.fromFriend && (scope === 'all' || scope === 'friends')) labels.push('Friend')
  const groups =
    scope === 'all' || scope === 'groups'
      ? endorsement.groups
      : endorsement.groups.filter((group) => group.id === scope)
  for (const group of groups) labels.push(group.name)
  return labels.map((label) => ` · ${label}`).join('')
}
