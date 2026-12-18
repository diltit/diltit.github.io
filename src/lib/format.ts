import type { Verdict } from '../types'

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'there'
}

export function daysAgoISODate(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function todayISODate(): string {
  return daysAgoISODate(0)
}

export function daysAgoTimestamp(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  date.setHours(19, 12, 0, 0)
  return date.toISOString()
}

export function formatDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!match) return iso
  const year = Number(match[1])
  const date = new Date(year, Number(match[2]) - 1, Number(match[3]))
  const sameYear = year === new Date().getFullYear()
  return date.toLocaleDateString(undefined, sameYear
    ? { month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatLongDate(date = new Date()): string {
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
}

export function sameDishName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

export function verdictRank(verdict: Verdict): number {
  if (verdict === 'loved') return 0
  if (verdict === 'liked') return 1
  return 2
}

export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase()
}

export function formatCityState(city: string, state: string): string {
  const trimmedCity = city.trim()
  const trimmedState = state.trim()
  if (trimmedCity && trimmedState) return `${trimmedCity}, ${trimmedState}`
  return trimmedCity || trimmedState
}

export function restaurantWhere(place: { city: string; state: string; neighborhood: string }): string {
  return formatCityState(place.city, place.state) || place.neighborhood.trim()
}

export function restaurantMeta(place: { cuisine: string; city: string; state: string; neighborhood: string }): string {
  return [place.cuisine.trim(), restaurantWhere(place)].filter(Boolean).join(' · ')
}

export function matchesCityState(
  place: { city: string; state: string; neighborhood?: string },
  city: string,
  state: string,
): boolean {
  const stateQuery = state.trim().toLowerCase()
  if (stateQuery && place.state.trim().toLowerCase() !== stateQuery) return false
  const cityQuery = city.trim().toLowerCase()
  if (!cityQuery) return true
  if (place.city.trim().toLowerCase().includes(cityQuery)) return true
  if (!place.city.trim() && (place.neighborhood ?? '').toLowerCase().includes(cityQuery)) return true
  return false
}
