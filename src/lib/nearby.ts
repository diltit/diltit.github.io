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

export async function findNearbyRestaurants(): Promise<NearbySearchResult> {
  if (demoMode) return demoNearby()

  const position = await readPosition()
  const latitude = position.coords.latitude
  const longitude = position.coords.longitude
  const [place, spots] = await Promise.all([
    reversePlace(latitude, longitude),
    queryOverpass(latitude, longitude),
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
}

async function demoNearby(): Promise<NearbySearchResult> {
  let origin = { latitude: 37.7955, longitude: -122.3937, city: 'San Francisco', state: 'CA' }
  let note = `Demo Mode is showing sample spots around ${origin.city}, ${origin.state}.`
  try {
    const position = await readPosition()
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

function readPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new AppError('This browser cannot share a location. Type the restaurant instead.'))
      return
    }
    const timer = window.setTimeout(() => {
      reject(new AppError('Finding your location took too long. Type the restaurant instead.'))
    }, 11000)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        window.clearTimeout(timer)
        resolve(position)
      },
      (error) => {
        window.clearTimeout(timer)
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

async function reversePlace(latitude: number, longitude: number): Promise<{ city: string; state: string }> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 6000)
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
  }
}

async function queryOverpass(latitude: number, longitude: number): Promise<NearbySpot[]> {
  const query = `
    [out:json][timeout:12];
    (
      node["amenity"~"^(restaurant|cafe|bar|fast_food|pub)$"](around:${SEARCH_RADIUS_METERS},${latitude},${longitude});
      way["amenity"~"^(restaurant|cafe|bar|fast_food|pub)$"](around:${SEARCH_RADIUS_METERS},${latitude},${longitude});
    );
    out center tags;
  `
  let lastError: unknown
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const payload = await postOverpass(endpoint, query)
      return parseOverpass(payload, latitude, longitude)
    } catch (caught) {
      lastError = caught
    }
  }
  throw lastError instanceof Error ? lastError : new AppError('Could not look up nearby restaurants. Type the name instead.')
}

async function postOverpass(endpoint: string, query: string): Promise<OverpassResponse> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 12000)
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    })
    if (!response.ok) throw new AppError('Nearby search timed out. Type the restaurant instead.')
    return (await response.json()) as OverpassResponse
  } catch (caught) {
    if (caught instanceof AppError) throw caught
    throw new AppError('Nearby search timed out. Type the restaurant instead.')
  } finally {
    window.clearTimeout(timer)
  }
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

function parseOverpass(payload: OverpassResponse, originLat: number, originLng: number): NearbySpot[] {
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
  return spots.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 20)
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
