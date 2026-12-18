import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { api } from '../lib/api'
import { messageFrom } from '../lib/errors'
import type {
  DishInput,
  Friendship,
  PublicProfile,
  RecommendationInput,
  Restaurant,
  RestaurantInput,
  Snapshot,
  WantToTryInput,
} from '../types'
import { emptySnapshot } from '../types'

interface DataValue extends Snapshot {
  loaded: boolean
  loadError: string | null
  friends: PublicProfile[]
  incomingRequests: Friendship[]
  outgoingRequests: Friendship[]
  refresh: () => Promise<void>
  saveRestaurant: (input: RestaurantInput, id?: string) => Promise<Restaurant>
  deleteRestaurant: (id: string) => Promise<void>
  saveDish: (input: DishInput, id?: string) => Promise<void>
  deleteDish: (id: string) => Promise<void>
  sendFriendRequest: (handle: string) => Promise<void>
  acceptFriendRequest: (id: string) => Promise<void>
  removeFriendship: (id: string) => Promise<void>
  sendRecommendation: (input: RecommendationInput) => Promise<void>
  dismissRecommendation: (id: string) => Promise<void>
  saveWantToTry: (input: WantToTryInput) => Promise<void>
  removeWantToTry: (id: string) => Promise<void>
}

const DataContext = createContext<DataValue | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!user) {
      setSnapshot(emptySnapshot)
      setLoadError(null)
      setLoaded(true)
      return
    }
    try {
      setSnapshot(await api.loadSnapshot())
      setLoadError(null)
    } catch (error) {
      setLoadError(messageFrom(error))
    } finally {
      setLoaded(true)
    }
  }, [user])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const saveRestaurant = useCallback(
    async (input: RestaurantInput, id?: string) => {
      const saved = await api.saveRestaurant(input, id)
      await refresh()
      return saved
    },
    [refresh],
  )

  const run = useCallback(
    async (action: () => Promise<void>) => {
      await action()
      await refresh()
    },
    [refresh],
  )

  const friends = useMemo(() => {
    if (!user) return []
    const list: PublicProfile[] = []
    for (const friendship of snapshot.friendships) {
      if (friendship.status !== 'accepted') continue
      const other = friendship.requesterId === user.id ? friendship.addressee : friendship.requester
      if (other) list.push(other)
    }
    return list.sort((a, b) => a.displayName.localeCompare(b.displayName))
  }, [snapshot.friendships, user])

  const incomingRequests = useMemo(
    () => snapshot.friendships.filter((friendship) => user && friendship.status === 'pending' && friendship.addresseeId === user.id),
    [snapshot.friendships, user],
  )

  const outgoingRequests = useMemo(
    () => snapshot.friendships.filter((friendship) => user && friendship.status === 'pending' && friendship.requesterId === user.id),
    [snapshot.friendships, user],
  )

  const value: DataValue = {
    ...snapshot,
    loaded,
    loadError,
    friends,
    incomingRequests,
    outgoingRequests,
    refresh,
    saveRestaurant,
    deleteRestaurant: (id) => run(() => api.deleteRestaurant(id)),
    saveDish: (input, id) => run(() => api.saveDish(input, id)),
    deleteDish: (id) => run(() => api.deleteDish(id)),
    sendFriendRequest: (handle) => run(() => api.sendFriendRequest(handle)),
    acceptFriendRequest: (id) => run(() => api.acceptFriendRequest(id)),
    removeFriendship: (id) => run(() => api.removeFriendship(id)),
    sendRecommendation: (input) => run(() => api.sendRecommendation(input)),
    dismissRecommendation: (id) => run(() => api.dismissRecommendation(id)),
    saveWantToTry: (input) => run(() => api.saveWantToTry(input)),
    removeWantToTry: (id) => run(() => api.removeWantToTry(id)),
  }

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData(): DataValue {
  const value = useContext(DataContext)
  if (!value) throw new Error('useData must be used inside DataProvider')
  return value
}
