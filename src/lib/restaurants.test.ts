import { describe, expect, it } from 'vitest'
import { escapeIlike, sameRestaurantPlace } from './restaurants'

describe('restaurant place matching', () => {
  it('treats the same name in two cities as different places', () => {
    expect(sameRestaurantPlace({ name: 'Starbucks', city: 'Austin', state: 'TX' }, { name: 'starbucks', city: 'Dallas', state: 'TX' })).toBe(false)
    expect(sameRestaurantPlace({ name: 'Starbucks', city: 'Austin', state: 'TX' }, { name: ' Starbucks ', city: 'austin', state: 'tx' })).toBe(true)
  })

  it('escapes ilike wildcards', () => {
    expect(escapeIlike('100%_cafe')).toBe('100\\%\\_cafe')
  })
})
