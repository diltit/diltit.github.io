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

export const US_STATES: { code: string; name: string }[] = [
  { code: 'AL', name: 'Alabama' },
  { code: 'AK', name: 'Alaska' },
  { code: 'AZ', name: 'Arizona' },
  { code: 'AR', name: 'Arkansas' },
  { code: 'CA', name: 'California' },
  { code: 'CO', name: 'Colorado' },
  { code: 'CT', name: 'Connecticut' },
  { code: 'DE', name: 'Delaware' },
  { code: 'DC', name: 'District of Columbia' },
  { code: 'FL', name: 'Florida' },
  { code: 'GA', name: 'Georgia' },
  { code: 'HI', name: 'Hawaii' },
  { code: 'ID', name: 'Idaho' },
  { code: 'IL', name: 'Illinois' },
  { code: 'IN', name: 'Indiana' },
  { code: 'IA', name: 'Iowa' },
  { code: 'KS', name: 'Kansas' },
  { code: 'KY', name: 'Kentucky' },
  { code: 'LA', name: 'Louisiana' },
  { code: 'ME', name: 'Maine' },
  { code: 'MD', name: 'Maryland' },
  { code: 'MA', name: 'Massachusetts' },
  { code: 'MI', name: 'Michigan' },
  { code: 'MN', name: 'Minnesota' },
  { code: 'MS', name: 'Mississippi' },
  { code: 'MO', name: 'Missouri' },
  { code: 'MT', name: 'Montana' },
  { code: 'NE', name: 'Nebraska' },
  { code: 'NV', name: 'Nevada' },
  { code: 'NH', name: 'New Hampshire' },
  { code: 'NJ', name: 'New Jersey' },
  { code: 'NM', name: 'New Mexico' },
  { code: 'NY', name: 'New York' },
  { code: 'NC', name: 'North Carolina' },
  { code: 'ND', name: 'North Dakota' },
  { code: 'OH', name: 'Ohio' },
  { code: 'OK', name: 'Oklahoma' },
  { code: 'OR', name: 'Oregon' },
  { code: 'PA', name: 'Pennsylvania' },
  { code: 'RI', name: 'Rhode Island' },
  { code: 'SC', name: 'South Carolina' },
  { code: 'SD', name: 'South Dakota' },
  { code: 'TN', name: 'Tennessee' },
  { code: 'TX', name: 'Texas' },
  { code: 'UT', name: 'Utah' },
  { code: 'VT', name: 'Vermont' },
  { code: 'VA', name: 'Virginia' },
  { code: 'WA', name: 'Washington' },
  { code: 'WV', name: 'West Virginia' },
  { code: 'WI', name: 'Wisconsin' },
  { code: 'WY', name: 'Wyoming' },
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
