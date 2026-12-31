import { describe, expect, it } from 'vitest'
import { isNewerVersion, looksLikeStaleClientError } from './appVersion'

describe('appVersion', () => {
  it('treats a different remote version as an update', () => {
    expect(isNewerVersion('abc123', 'old456')).toBe(true)
    expect(isNewerVersion('same', 'same')).toBe(false)
    expect(isNewerVersion(null, 'abc')).toBe(false)
    expect(isNewerVersion('abc', 'dev')).toBe(false)
  })

  it('recognizes permission and column errors that often mean a stale client', () => {
    expect(looksLikeStaleClientError('permission denied for table profiles')).toBe(true)
    expect(looksLikeStaleClientError('permission denied for relation profiles')).toBe(true)
    expect(looksLikeStaleClientError("Could not find the 'is_admin' column of 'profiles' in the schema cache")).toBe(
      true,
    )
    expect(looksLikeStaleClientError('That @handle is already taken.')).toBe(false)
  })
})
