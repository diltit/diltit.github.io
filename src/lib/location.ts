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

export function stateCodeFromName(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (/^[A-Za-z]{2}$/.test(trimmed)) return trimmed.toUpperCase()
  const match = US_STATES.find((item) => item.name.toLowerCase() === trimmed.toLowerCase())
  return match?.code ?? trimmed
}

export async function detectCurrentPlace(): Promise<ResolvedPlace> {
  const position = await readBrowserPosition()
  const resolved = await reverseGeocode(position.coords.latitude, position.coords.longitude)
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

function readBrowserPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new AppError('This browser cannot share a location. Pick a city and state instead.'))
      return
    }
    navigator.geolocation.getCurrentPosition(resolve, (error) => {
      if (error.code === error.PERMISSION_DENIED) {
        reject(new AppError('Location permission was denied. Pick a city and state instead.'))
        return
      }
      if (error.code === error.TIMEOUT) {
        reject(new AppError('Finding your location took too long. Pick a city and state instead.'))
        return
      }
      reject(new AppError('Could not read your location. Pick a city and state instead.'))
    }, {
      enableHighAccuracy: false,
      timeout: 10000,
      maximumAge: 5 * 60 * 1000,
    })
  })
}

async function reverseGeocode(latitude: number, longitude: number): Promise<Omit<ResolvedPlace, 'source'>> {
  try {
    return await reverseWithBigDataCloud(latitude, longitude)
  } catch {
    try {
      return await reverseWithNominatim(latitude, longitude)
    } catch {
      throw new AppError('Found your position, but could not turn it into a city. Pick a city and state instead.')
    }
  }
}

async function reverseWithBigDataCloud(latitude: number, longitude: number): Promise<Omit<ResolvedPlace, 'source'>> {
  const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client')
  url.searchParams.set('latitude', String(latitude))
  url.searchParams.set('longitude', String(longitude))
  url.searchParams.set('localityLanguage', 'en')
  const response = await fetch(url)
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
  const state = stateCodeFromName(code || data.principalSubdivision || '')
  if (!city && !state) throw new Error('empty geocode')
  return { city, state, label: formatCityState(city, state) }
}

async function reverseWithNominatim(latitude: number, longitude: number): Promise<Omit<ResolvedPlace, 'source'>> {
  const url = new URL('https://nominatim.openstreetmap.org/reverse')
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('lat', String(latitude))
  url.searchParams.set('lon', String(longitude))
  const response = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error('geocode failed')
  const data = (await response.json()) as {
    address?: { city?: string; town?: string; village?: string; hamlet?: string; state?: string }
  }
  const address = data.address ?? {}
  const city = (address.city || address.town || address.village || address.hamlet || '').trim()
  const state = stateCodeFromName(address.state ?? '')
  if (!city && !state) throw new Error('empty geocode')
  return { city, state, label: formatCityState(city, state) }
}
