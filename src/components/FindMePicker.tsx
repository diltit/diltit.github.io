import { MapPin } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { messageFrom } from '../lib/errors'
import { formatCityState } from '../lib/format'
import { findNearbyRestaurants, formatDistance, type NearbySpot } from '../lib/nearby'
import { FormError } from './ui'

export function FindMePicker({
  onPick,
  autoStart = false,
}: {
  onPick: (spot: NearbySpot) => void
  autoStart?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [spots, setSpots] = useState<NearbySpot[]>([])
  const lookupSeq = useRef(0)
  const lookupAbort = useRef<AbortController | null>(null)

  useEffect(() => {
    if (autoStart) void onFindMe()
    return () => {
      lookupAbort.current?.abort()
    }
    // Start once when the picker is opened from the Restaurants page shortcut.
  }, [autoStart])

  async function onFindMe() {
    lookupAbort.current?.abort()
    const controller = new AbortController()
    lookupAbort.current = controller
    const seq = ++lookupSeq.current
    setOpen(true)
    setLoading(true)
    setError(null)
    setNote(null)
    try {
      const result = await findNearbyRestaurants(controller.signal)
      if (seq !== lookupSeq.current) return
      setSpots(result.spots)
      setNote(result.note)
    } catch (caught) {
      if (seq !== lookupSeq.current) return
      setSpots([])
      setError(messageFrom(caught))
    } finally {
      if (seq === lookupSeq.current) setLoading(false)
    }
  }

  return (
    <div className="space-y-3" data-testid="find-me-picker">
      <button type="button" className="btn-secondary w-full sm:w-auto" data-testid="find-me" onClick={() => void onFindMe()} disabled={loading}>
        <MapPin size={16} />
        {loading ? 'Finding nearby spots…' : 'Find Me'}
      </button>
      {open ? (
        <div className="rounded-2xl border border-line bg-white p-3">
          {note ? <p className="mb-2 text-sm text-muted">{note}</p> : null}
          <FormError message={error} />
          {loading ? <p className="text-sm text-muted">Looking around you…</p> : null}
          {!loading && spots.length > 0 ? (
            <ul className="max-h-56 space-y-2 overflow-y-auto">
              {spots.map((spot) => (
                <li key={spot.id}>
                  <button
                    type="button"
                    className="flex w-full flex-col rounded-2xl border border-line px-3 py-2.5 text-left hover:border-ember/40"
                    data-testid="nearby-spot"
                    onClick={() => {
                      onPick(spot)
                      setOpen(false)
                    }}
                  >
                    <span className="font-semibold">{spot.name}</span>
                    <span className="text-sm text-muted">
                      {formatDistance(spot.distanceMeters)}
                      {formatCityState(spot.city, spot.state) ? ` · ${formatCityState(spot.city, spot.state)}` : ''}
                      {spot.cuisine ? ` · ${spot.cuisine}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {!loading && !error && spots.length === 0 ? (
            <p className="text-sm text-muted">No nearby spots yet. Type the restaurant name instead.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
