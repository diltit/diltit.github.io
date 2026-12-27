import { demoMode } from './config'
import { AppError } from './errors'
import { formatCityState } from './format'
import { stateCodeFromName } from './location'

export interface NearbySpot {
  id: string
  name: string
  cuisine: string
  city: string
  state: string
  latitude: number
  longitude: number
  distanceMeters: number
}

export interface NearbySearchResult {
  spots: NearbySpot[]
  city: string
  state: string
  source: 'geolocation' | 'demo'
  note: string | null
}

const SEARCH_RADIUS_METERS = 800
const RESULT_LIMIT = 20
const PHOTON_TIMEOUT_MS = 8000
const OVERPASS_QUERY_TIMEOUT_S = 8
const OVERPASS_TIMEOUT_MS = (OVERPASS_QUERY_TIMEOUT_S + 2) * 1000
const PHOTON_OSM_TAGS = [
  'amenity:restaurant',
  'amenity:cafe',
  'amenity:fast_food',
  'amenity:bar',
  'amenity:pub',
]
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]

const DEMO_SPOTS: Array<Omit<NearbySpot, 'distanceMeters'>> = [
  { id: 'demo-osteria', name: 'Osteria Mare', cuisine: 'Italian', city: 'San Francisco', state: 'CA', latitude: 37.7999, longitude: -122.4075 },
  { id: 'demo-harbor', name: 'Harbor & Rye', cuisine: 'Seafood', city: 'San Francisco', state: 'CA', latitude: 37.7955, longitude: -122.3937 },
  { id: 'demo-lantern', name: 'Lantern Room', cuisine: 'Thai', city: 'San Francisco', state: 'CA', latitude: 37.7599, longitude: -122.4148 },
  { id: 'demo-tartine', name: 'Tartine Manufactory', cuisine: 'Bakery', city: 'San Francisco', state: 'CA', latitude: 37.7614, longitude: -122.4116 },
  { id: 'demo-zuni', name: 'Zuni Café', cuisine: 'American', city: 'San Francisco', state: 'CA', latitude: 37.7736, longitude: -122.4216 },
  { id: 'demo-loro', name: 'Loro', cuisine: 'Texas BBQ', city: 'Austin', state: 'TX', latitude: 30.2849, longitude: -97.7431 },
  { id: 'demo-franklin', name: 'Franklin Barbecue', cuisine: 'Texas BBQ', city: 'Austin', state: 'TX', latitude: 30.2701, longitude: -97.7313 },
  { id: 'demo-veracruz', name: 'Veracruz All Natural', cuisine: 'Mexican', city: 'Austin', state: 'TX', latitude: 30.2634, longitude: -97.7275 },
]

class NearbyTimeoutError extends Error {
  constructor() {
    super('Nearby lookup timed out.')
    this.name = 'NearbyTimeoutError'
  }
}

class NearbyLookupError extends Error {
  constructor() {
    super('Nearby lookup failed.')
    this.name = 'NearbyLookupError'
  }
}

export function formatDistance(meters: number): string {
  if (meters < 305) return `${Math.max(1, Math.round(meters * 3.28084))} ft away`
  return `${(meters / 1609.344).toFixed(meters < 1609 ? 1 : 0)} mi away`
}

export function distanceMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180
  const dLat = toRad(bLat - aLat)
  const dLng = toRad(bLng - aLng)
  const lat1 = toRad(aLat)
  const lat2 = toRad(bLat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export async function findNearbyRestaurants(signal?: AbortSignal): Promise<NearbySearchResult> {
  if (demoMode) return demoNearby(signal)

  const position = await readPosition(signal)
  if (signal?.aborted) throw new AppError('Nearby lookup was cancelled.')
  const latitude = position.coords.latitude
  const longitude = position.coords.longitude
  try {
    const [place, spots] = await Promise.all([
      reversePlace(latitude, longitude, signal),
      queryNearbySpots(latitude, longitude, signal),
    ])
    const withPlace = spots
      .map((spot) => ({
        ...spot,
        city: spot.city || place.city,
        state: spot.state || place.state,
      }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
    if (withPlace.length === 0) {
      throw new AppError('No restaurants turned up nearby. Try typing the name instead.')
    }
    return {
      spots: withPlace,
      city: place.city,
      state: place.state,
      source: 'geolocation',
      note: place.city || place.state ? `Near ${formatCityState(place.city, place.state)}.` : null,
    }
  } catch (caught) {
    if (caught instanceof AppError) throw caught
    if (signal?.aborted) throw new AppError('Nearby lookup was cancelled.')
    if (caught instanceof NearbyTimeoutError) {
      throw new AppError('Nearby search timed out. Type the restaurant instead.')
    }
    throw new AppError('Nearby restaurants could not be loaded. Type the restaurant name instead.')
  }
}

async function demoNearby(signal?: AbortSignal): Promise<NearbySearchResult> {
  let origin = { latitude: 37.7955, longitude: -122.3937, city: 'San Francisco', state: 'CA' }
  let note: string
  try {
    const position = await readPosition(signal)
    const austin = distanceMeters(position.coords.latitude, position.coords.longitude, 30.2672, -97.7431)
    const sf = distanceMeters(position.coords.latitude, position.coords.longitude, 37.7749, -122.4194)
    origin =
      austin < sf
        ? { latitude: position.coords.latitude, longitude: position.coords.longitude, city: 'Austin', state: 'TX' }
        : { latitude: position.coords.latitude, longitude: position.coords.longitude, city: 'San Francisco', state: 'CA' }
    note = `Demo Mode is showing sample spots around ${origin.city}, ${origin.state}.`
  } catch (caught) {
    const reason = caught instanceof Error ? caught.message : 'Location was unavailable.'
    note = `Demo Mode is showing sample spots around ${origin.city}, ${origin.state}. ${reason}`
  }

  const spots = DEMO_SPOTS.filter((spot) => spot.city === origin.city)
    .map((spot) => ({
      ...spot,
      distanceMeters: distanceMeters(origin.latitude, origin.longitude, spot.latitude, spot.longitude),
    }))
    .sort((a, b) => a.distanceMeters - b.distanceMeters)

  return {
    spots,
    city: origin.city,
    state: origin.state,
    source: 'demo',
    note,
  }
}

function readPosition(signal?: AbortSignal): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new AppError('This browser cannot share a location. Type the restaurant instead.'))
      return
    }
    const timer = window.setTimeout(() => {
      reject(new AppError('Finding your location took too long. Type the restaurant instead.'))
    }, 11000)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new AppError('Nearby lookup was cancelled.'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    navigator.geolocation.getCurrentPosition(
      (position) => {
        window.clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        resolve(position)
      },
      (error) => {
        window.clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        if (error.code === error.PERMISSION_DENIED) {
          reject(new AppError('Location permission was denied. Type the restaurant instead.'))
          return
        }
        if (error.code === error.TIMEOUT) {
          reject(new AppError('Finding your location took too long. Type the restaurant instead.'))
          return
        }
        reject(new AppError('Could not read your location. Type the restaurant instead.'))
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60 * 1000 },
    )
  })
}

async function reversePlace(latitude: number, longitude: number, signal?: AbortSignal): Promise<{ city: string; state: string }> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 6000)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client')
    url.searchParams.set('latitude', String(latitude))
    url.searchParams.set('longitude', String(longitude))
    url.searchParams.set('localityLanguage', 'en')
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) throw new Error('geocode failed')
    const data = (await response.json()) as {
      city?: string
      locality?: string
      principalSubdivision?: string
      principalSubdivisionCode?: string
    }
    const city = (data.city || data.locality || '').trim()
    const code = data.principalSubdivisionCode?.includes('-')
      ? data.principalSubdivisionCode.split('-').pop() ?? ''
      : data.principalSubdivisionCode ?? ''
    return { city, state: stateCodeFromName(code || data.principalSubdivision || '') }
  } catch {
    return { city: '', state: '' }
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

async function queryNearbySpots(latitude: number, longitude: number, signal?: AbortSignal): Promise<NearbySpot[]> {
  let photonTimedOut = false
  let photonFailed = false
  try {
    const photonSpots = await queryPhoton(latitude, longitude, signal)
    if (photonSpots.length > 0) return photonSpots
  } catch (caught) {
    if (signal?.aborted) throw new AppError('Nearby lookup was cancelled.')
    photonFailed = true
    photonTimedOut = caught instanceof NearbyTimeoutError
  }

  try {
    return await queryOverpass(latitude, longitude, signal)
  } catch (caught) {
    const overpassTimedOut = caught instanceof NearbyTimeoutError
    if (overpassTimedOut && (!photonFailed || photonTimedOut)) {
      throw new NearbyTimeoutError()
    }
    throw new NearbyLookupError()
  }
}

async function queryPhoton(latitude: number, longitude: number, signal?: AbortSignal): Promise<NearbySpot[]> {
  const url = new URL('https://photon.komoot.io/reverse')
  url.searchParams.set('lat', String(latitude))
  url.searchParams.set('lon', String(longitude))
  url.searchParams.set('limit', '50')
  for (const tag of PHOTON_OSM_TAGS) url.searchParams.append('osm_tag', tag)
  const payload = await fetchJson(url, { headers: { Accept: 'application/json' } }, PHOTON_TIMEOUT_MS, signal)
  return parsePhoton(payload, latitude, longitude)
}

async function queryOverpass(latitude: number, longitude: number, signal?: AbortSignal): Promise<NearbySpot[]> {
  const query = `
    [out:json][timeout:${OVERPASS_QUERY_TIMEOUT_S}];
    (
      node["amenity"~"^(restaurant|cafe|bar|fast_food|pub)$"](around:${SEARCH_RADIUS_METERS},${latitude},${longitude});
      way["amenity"~"^(restaurant|cafe|bar|fast_food|pub)$"](around:${SEARCH_RADIUS_METERS},${latitude},${longitude});
    );
    out center tags;
  `
  let lastError: unknown
  let timedOut = true
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const payload = await postOverpass(endpoint, query, signal)
      return parseOverpass(payload, latitude, longitude)
    } catch (caught) {
      lastError = caught
      if (!(caught instanceof NearbyTimeoutError)) timedOut = false
    }
  }
  if (timedOut) throw new NearbyTimeoutError()
  throw lastError instanceof NearbyLookupError || lastError instanceof NearbyTimeoutError
    ? lastError
    : new NearbyLookupError()
}

async function postOverpass(endpoint: string, query: string, signal?: AbortSignal): Promise<OverpassResponse> {
  const payload = await fetchJson(
    endpoint,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
      body: `data=${encodeURIComponent(query)}`,
    },
    OVERPASS_TIMEOUT_MS,
    signal,
  )
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new NearbyLookupError()
  return payload as OverpassResponse
}

async function fetchJson(input: RequestInfo | URL, init: RequestInit, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  if (signal?.aborted) throw new AppError('Nearby lookup was cancelled.')
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const response = await fetch(input, { ...init, signal: controller.signal })
    if (!response.ok) throw new NearbyLookupError()
    const text = await response.text()
    return parseJsonBody(text)
  } catch (caught) {
    if (caught instanceof AppError) throw caught
    if (signal?.aborted) throw new AppError('Nearby lookup was cancelled.')
    if (caught instanceof NearbyLookupError || caught instanceof NearbyTimeoutError) throw caught
    if (isAbortError(caught)) throw new NearbyTimeoutError()
    throw new NearbyLookupError()
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

function parseJsonBody(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed || trimmed.startsWith('<')) throw new NearbyLookupError()
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    throw new NearbyLookupError()
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')
}

interface PhotonResponse {
  features?: Array<{
    properties?: {
      name?: string
      osm_id?: number
      osm_type?: string
      osm_value?: string
      cuisine?: string
      city?: string
      state?: string
    }
    geometry?: {
      coordinates?: number[]
    }
  }>
}

export function parsePhoton(payload: unknown, originLat: number, originLng: number): NearbySpot[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new NearbyLookupError()
  const features = (payload as PhotonResponse).features
  if (features != null && !Array.isArray(features)) throw new NearbyLookupError()
  const seen = new Set<string>()
  const spots: NearbySpot[] = []
  for (const feature of features ?? []) {
    const name = feature.properties?.name?.trim()
    const longitude = feature.geometry?.coordinates?.[0]
    const latitude = feature.geometry?.coordinates?.[1]
    if (!name || latitude == null || longitude == null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      continue
    }
    const key = `${name.toLowerCase()}|${latitude.toFixed(5)}|${longitude.toFixed(5)}`
    if (seen.has(key)) continue
    seen.add(key)
    const meters = distanceMeters(originLat, originLng, latitude, longitude)
    if (meters > SEARCH_RADIUS_METERS + 50) continue
    const osmType = feature.properties?.osm_type ?? 'photon'
    const osmId = feature.properties?.osm_id ?? `${latitude.toFixed(5)}-${longitude.toFixed(5)}`
    spots.push({
      id: `${osmType}-${osmId}`,
      name,
      cuisine: cuisineFromTags({
        cuisine: feature.properties?.cuisine ?? '',
        amenity: feature.properties?.osm_value ?? '',
      }),
      city: (feature.properties?.city ?? '').trim(),
      state: stateCodeFromName(feature.properties?.state ?? ''),
      latitude,
      longitude,
      distanceMeters: meters,
    })
  }
  return spots.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, RESULT_LIMIT)
}

interface OverpassResponse {
  elements?: Array<{
    id: number
    type: string
    lat?: number
    lon?: number
    center?: { lat: number; lon: number }
    tags?: Record<string, string>
  }>
}

export function parseOverpass(payload: OverpassResponse, originLat: number, originLng: number): NearbySpot[] {
  const seen = new Set<string>()
  const spots: NearbySpot[] = []
  for (const element of payload.elements ?? []) {
    const name = element.tags?.name?.trim()
    const latitude = element.lat ?? element.center?.lat
    const longitude = element.lon ?? element.center?.lon
    if (!name || latitude == null || longitude == null) continue
    const key = `${name.toLowerCase()}|${latitude.toFixed(5)}|${longitude.toFixed(5)}`
    if (seen.has(key)) continue
    seen.add(key)
    const meters = distanceMeters(originLat, originLng, latitude, longitude)
    if (meters > SEARCH_RADIUS_METERS + 50) continue
    spots.push({
      id: `${element.type}-${element.id}`,
      name,
      cuisine: cuisineFromTags(element.tags ?? {}),
      city: (element.tags?.['addr:city'] ?? '').trim(),
      state: stateCodeFromName(element.tags?.['addr:state'] ?? ''),
      latitude,
      longitude,
      distanceMeters: meters,
    })
  }
  return spots.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, RESULT_LIMIT)
}

function cuisineFromTags(tags: Record<string, string>): string {
  const cuisine = (tags.cuisine ?? '').split(';')[0]?.trim() ?? ''
  if (cuisine) return titleCase(cuisine.replace(/_/g, ' '))
  if (tags.amenity === 'cafe') return 'Cafe'
  if (tags.amenity === 'bar') return 'Bar'
  if (tags.amenity === 'pub') return 'Pub'
  if (tags.amenity === 'fast_food') return 'Fast food'
  return ''
}

function titleCase(value: string): string {
  return value.replace(/\b\w/g, (char) => char.toUpperCase()).slice(0, 40)
}
