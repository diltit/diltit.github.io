import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { messageFrom } from '../lib/errors'
import type { Profile, ProfileInput, SignUpInput, SignUpResult } from '../types'

interface AuthValue {
  ready: boolean
  bootError: string | null
  user: Profile | null
  signIn: (email: string, password: string) => Promise<void>
  signUp: (input: SignUpInput) => Promise<SignUpResult>
  signOut: () => Promise<void>
  updateProfile: (input: ProfileInput) => Promise<void>
  uploadAvatar: (image: Blob) => Promise<void>
  removeAvatar: () => Promise<void>
  reload: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [bootError, setBootError] = useState<string | null>(null)
  const [user, setUser] = useState<Profile | null>(null)

  const reload = useCallback(async () => {
    const profile = await api.getSession()
    setUser(profile)
    setBootError(null)
  }, [])

  useEffect(() => {
    let cancelled = false
    api
      .getSession()
      .then((profile) => {
        if (cancelled) return
        setUser(profile)
        setReady(true)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setBootError(messageFrom(error))
        setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const profile = await api.signIn(email, password)
    setUser(profile)
    setBootError(null)
  }, [])

  const signUp = useCallback(async (input: SignUpInput) => {
    const result = await api.signUp(input)
    if (result.profile) {
      setUser(result.profile)
      setBootError(null)
    }
    return result
  }, [])

  const signOut = useCallback(async () => {
    await api.signOut()
    setUser(null)
    setBootError(null)
  }, [])

  const updateProfile = useCallback(async (input: ProfileInput) => {
    const profile = await api.updateProfile(input)
    setUser(profile)
  }, [])

  const uploadAvatar = useCallback(async (image: Blob) => {
    const profile = await api.uploadAvatar(image)
    setUser(profile)
  }, [])

  const removeAvatar = useCallback(async () => {
    const profile = await api.removeAvatar()
    setUser(profile)
  }, [])

  return (
    <AuthContext.Provider value={{ ready, bootError, user, signIn, signUp, signOut, updateProfile, uploadAvatar, removeAvatar, reload }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
