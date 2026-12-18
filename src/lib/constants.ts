import type { Category, Verdict } from '../types'

export const AVATAR_COLORS: { id: string; value: string; label: string }[] = [
  { id: 'ember', value: '#9E3F22', label: 'Ember' },
  { id: 'amber', value: '#A85A12', label: 'Amber' },
  { id: 'gold', value: '#8A5A12', label: 'Gold' },
  { id: 'sage', value: '#2C5A38', label: 'Sage' },
  { id: 'teal', value: '#1F5550', label: 'Teal' },
  { id: 'dusk', value: '#2C4564', label: 'Dusk' },
  { id: 'plum', value: '#593E66', label: 'Plum' },
  { id: 'wine', value: '#7A3044', label: 'Wine' },
  { id: 'coffee', value: '#4A3C30', label: 'Coffee' },
]

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'appetizer', label: 'Appetizer' },
  { id: 'main', label: 'Main' },
  { id: 'side', label: 'Side' },
  { id: 'dessert', label: 'Dessert' },
  { id: 'drink', label: 'Drink' },
]

export const VERDICTS: { id: Verdict; label: string }[] = [
  { id: 'loved', label: 'Loved it' },
  { id: 'liked', label: 'Liked it' },
  { id: 'skip', label: 'Skip it' },
]

export function colorFromHandle(handle: string): string {
  let hash = 0
  for (const char of handle) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return AVATAR_COLORS[hash % AVATAR_COLORS.length].value
}

export function categoryLabel(category: Category): string {
  return CATEGORIES.find((item) => item.id === category)?.label ?? category
}

export function verdictLabel(verdict: Verdict): string {
  return VERDICTS.find((item) => item.id === verdict)?.label ?? verdict
}
