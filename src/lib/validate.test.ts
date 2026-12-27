import { describe, expect, it } from 'vitest'
import { validateEmail, validatePassword, validateRestaurant, validateSignUp } from './validate'

describe('validate', () => {
  it('accepts a restaurant with a name', () => {
    expect(validateRestaurant({ name: ' Osteria Mare ', cuisine: 'Italian', city: 'Austin', state: 'tx', notes: '' })).toMatchObject({
      name: 'Osteria Mare',
      state: 'TX',
    })
  })

  it('rejects an empty restaurant name', () => {
    expect(() => validateRestaurant({ name: '  ', cuisine: '', city: '', state: '', notes: '' })).toThrow(/restaurant name/)
  })

  it('normalizes sign-up email and handle', () => {
    expect(
      validateSignUp({
        email: ' Eddie@Demo.Local ',
        password: 'secret1',
        displayName: 'Eddie',
        handle: '@Eddie',
      }),
    ).toEqual({ email: 'eddie@demo.local', displayName: 'Eddie', handle: 'eddie' })
  })

  it('rejects a short password and a bad email', () => {
    expect(() => validatePassword('123')).toThrow(/6 characters/)
    expect(() => validateEmail('not-an-email')).toThrow(/valid email/)
  })
})
