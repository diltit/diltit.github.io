import { US_STATES } from './constants'
import { AppError } from './errors'
import { formatCityState } from './format'

export interface ResolvedPlace {
  city: string
  state: string
  label: string
  source: 'geolocation' | 'demo' | 'manual'
}

export const DEMO_NEAR_ME: ResolvedPlace = {
  city: 'San Francisco',
  state: 'CA',
  label: 'San Francisco, CA',
  source: 'demo',
}

const GEOCODE_TIMEOUT_MS = 8000
const PLACE_OSM_VALUES = new Set(['city', 'town', 'village', 'hamlet', 'municipality'])

export function stateCodeFromName(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (/^[A-Za-z]{2}$/.test(trimmed)) return trimmed.toUpperCase()
  const match = US_STATES.find((item) => item.name.toLowerCase() === trimmed.toLowerCase())
  return match?.code ?? trimmed
}

export async function detectCurrentPlace(signal?: AbortSignal): Promise<ResolvedPlace> {
  const position = await readBrowserPosition(signal)
  throwIfAborted(signal)
  const resolved = await reverseGeocode(position.coords.latitude, position.coords.longitude, signal)
  return { ...resolved, source: 'geolocation' }
}

export function placeFromCityState(city: string, state: string, source: ResolvedPlace['source'] = 'manual'): ResolvedPlace {
  const nextState = stateCodeFromName(state)
  const nextCity = city.trim()
  return {
    city: nextCity,
    state: nextState,
    label: formatCityState(nextCity, nextState) || 'Anywhere',
    source,
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new AppError('Location lookup was cancelled.')
}

function readBrowserPosition(signal?: AbortSignal): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new AppError('This browser cannot share a location. Pick a city and state instead.'))
      return
    }
    const timer = window.setTimeout(() => {
      reject(new AppError('Finding your location took too long. Pick a city and state instead.'))
    }, 11000)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new AppError('Location lookup was cancelled.'))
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
          reject(new AppError('Location permission was denied. Pick a city and state instead.'))
          return
        }
        if (error.code === error.TIMEOUT) {
          reject(new AppError('Finding your location took too long. Pick a city and state instead.'))
          return
        }
        reject(new AppError('Could not read your location. Pick a city and state instead.'))
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 5 * 60 * 1000,
      },
    )
  })
}

async function reverseGeocode(latitude: number, longitude: number, signal?: AbortSignal): Promise<Omit<ResolvedPlace, 'source'>> {
  try {
    return await reverseWithPhoton(latitude, longitude, signal)
  } catch (caught) {
    throwIfAborted(signal)
    if (caught instanceof AppError && caught.message === 'Location lookup was cancelled.') throw caught
    try {
      return await reverseWithBigDataCloud(latitude, longitude, signal)
    } catch (fallback) {
      throwIfAborted(signal)
      if (fallback instanceof AppError && fallback.message === 'Location lookup was cancelled.') throw fallback
      throw new AppError('Found your position, but could not turn it into a city. Pick a city and state instead.')
    }
  }
}

async function reverseWithPhoton(latitude: number, longitude: number, signal?: AbortSignal): Promise<Omit<ResolvedPlace, 'source'>> {
  try {
    return await photonReversePlace(latitude, longitude, signal)
  } catch {
    throwIfAborted(signal)
    return await photonReversePlace(latitude, longitude, signal)
  }
}

async function photonReversePlace(latitude: number, longitude: number, signal?: AbortSignal): Promise<Omit<ResolvedPlace, 'source'>> {
  const url = new URL('https://photon.komoot.io/reverse')
  url.searchParams.set('lat', String(latitude))
  url.searchParams.set('lon', String(longitude))
  url.searchParams.set('limit', '8')
  const payload = await fetchJson(url, { headers: { Accept: 'application/json' } }, signal)
  const place = placeFromPhoton(payload)
  if (!place) throw new Error('empty geocode')
  return place
}

function placeFromPhoton(payload: unknown): Omit<ResolvedPlace, 'source'> | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const features = (payload as PhotonResponse).features
  if (!Array.isArray(features)) return null

  let city = ''
  let state = ''
  for (const feature of features) {
    const properties = feature.properties ?? {}
    const nextCity = cityFromPhoton(properties)
    const nextState = stateCodeFromName(properties.state ?? '')
    if (!city && nextCity) city = nextCity
    if (!state && nextState) state = nextState
    if (city && state) break
  }
  if (!city && !state) return null
  return { city, state, label: formatCityState(city, state) }
}

function cityFromPhoton(properties: PhotonProperties): string {
  const city = (properties.city ?? '').trim()
  if (city) return city
  const osmValue = (properties.osm_value ?? '').trim().toLowerCase()
  if (properties.osm_key === 'place' && PLACE_OSM_VALUES.has(osmValue)) {
    return (properties.name ?? '').trim()
  }
  return ''
}

async function reverseWithBigDataCloud(latitude: number, longitude: number, signal?: AbortSignal): Promise<Omit<ResolvedPlace, 'source'>> {
  const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client')
  url.searchParams.set('latitude', String(latitude))
  url.searchParams.set('longitude', String(longitude))
  url.searchParams.set('localityLanguage', 'en')
  const data = (await fetchJson(url, {}, signal)) as {
    city?: string
    locality?: string
    principalSubdivision?: string
    principalSubdivisionCode?: string
  }
  const city = (data.city || data.locality || '').trim()
  const code = data.principalSubdivisionCode?.includes('-')
    ? data.principalSubdivisionCode.split('-').pop() ?? ''
    : data.principalSubdivisionCode ?? ''
  const state = stateCodeFromName(code || data.principalSubdivision || '')
  if (!city && !state) throw new Error('empty geocode')
  return { city, state, label: formatCityState(city, state) }
}

async function fetchJson(input: URL, init: RequestInit = {}, signal?: AbortSignal): Promise<unknown> {
  throwIfAborted(signal)
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), GEOCODE_TIMEOUT_MS)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const response = await fetch(input, { ...init, signal: controller.signal })
    if (!response.ok) throw new Error('geocode failed')
    const text = await response.text()
    return parseJsonBody(text)
  } catch (caught) {
    if (signal?.aborted) throw new AppError('Location lookup was cancelled.')
    throw caught
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

function parseJsonBody(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed || trimmed.startsWith('<')) throw new Error('geocode failed')
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    throw new Error('geocode failed')
  }
}

interface PhotonProperties {
  name?: string
  city?: string
  state?: string
  osm_key?: string
  osm_value?: string
}

interface PhotonResponse {
  features?: Array<{
    properties?: PhotonProperties
  }>
}
