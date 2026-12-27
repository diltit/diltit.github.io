import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { api } from '../lib/api'
import { messageFrom } from '../lib/errors'
import type {
  DishInput,
  FoodGroup,
  Friendship,
  GroupInput,
  GroupMember,
  GroupRecommendationInput,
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
  myGroups: FoodGroup[]
  adminJoinRequests: GroupMember[]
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
  createGroup: (input: GroupInput) => Promise<FoodGroup>
  requestToJoin: (groupId: string) => Promise<void>
  reviewJoinRequest: (memberId: string, decision: 'approved' | 'declined') => Promise<void>
  removeGroupMember: (memberId: string) => Promise<void>
  promoteGroupMember: (memberId: string) => Promise<void>
  leaveGroup: (groupId: string) => Promise<void>
  sendGroupRecommendation: (input: GroupRecommendationInput) => Promise<void>
  archiveGroup: (groupId: string) => Promise<void>
  unarchiveGroup: (groupId: string) => Promise<void>
  deleteGroup: (groupId: string) => Promise<void>
}

const DataContext = createContext<DataValue | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const userIdRef = useRef(userId)
  const refreshSeq = useRef(0)
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  userIdRef.current = userId

  const refresh = useCallback(async () => {
    const seq = ++refreshSeq.current
    const requestedUserId = userIdRef.current
    if (!requestedUserId) {
      setSnapshot(emptySnapshot)
      setLoadError(null)
      setLoaded(true)
      return
    }
    try {
      const next = await api.loadSnapshot()
      if (seq !== refreshSeq.current || userIdRef.current !== requestedUserId) return
      setSnapshot(next)
      setLoadError(null)
    } catch (error) {
      if (seq !== refreshSeq.current || userIdRef.current !== requestedUserId) return
      setLoadError(messageFrom(error))
    } finally {
      if (seq === refreshSeq.current && userIdRef.current === requestedUserId) setLoaded(true)
    }
  }, [])

  useEffect(() => {
    refreshSeq.current += 1
    setSnapshot(emptySnapshot)
    setLoadError(null)
    setLoaded(!userId)
    void refresh()
  }, [userId, refresh])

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

  const myGroups = useMemo(() => {
    if (!user) return []
    const ids = new Set(
      snapshot.groupMembers
        .filter((member) => member.userId === user.id && member.status === 'approved')
        .map((member) => member.groupId),
    )
    return snapshot.groups.filter((group) => ids.has(group.id) && !group.archivedAt).sort((a, b) => a.name.localeCompare(b.name))
  }, [snapshot.groupMembers, snapshot.groups, user])

  const adminJoinRequests = useMemo(() => {
    if (!user) return []
    const adminGroups = new Set(
      snapshot.groupMembers
        .filter((member) => member.userId === user.id && member.role === 'admin' && member.status === 'approved')
        .map((member) => member.groupId),
    )
    const active = new Set(snapshot.groups.filter((group) => !group.archivedAt).map((group) => group.id))
    return snapshot.groupMembers.filter((member) => member.status === 'pending' && adminGroups.has(member.groupId) && active.has(member.groupId))
  }, [snapshot.groupMembers, user])

  const value: DataValue = {
    ...snapshot,
    loaded,
    loadError,
    friends,
    incomingRequests,
    outgoingRequests,
    myGroups,
    adminJoinRequests,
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
    createGroup: async (input) => {
      const saved = await api.createGroup(input)
      await refresh()
      return saved
    },
    requestToJoin: (groupId) => run(() => api.requestToJoin(groupId)),
    reviewJoinRequest: (memberId, decision) => run(() => api.reviewJoinRequest(memberId, decision)),
    removeGroupMember: (memberId) => run(() => api.removeGroupMember(memberId)),
    promoteGroupMember: (memberId) => run(() => api.promoteGroupMember(memberId)),
    leaveGroup: (groupId) => run(() => api.leaveGroup(groupId)),
    sendGroupRecommendation: (input) => run(() => api.sendGroupRecommendation(input)),
    archiveGroup: (groupId) => run(() => api.archiveGroup(groupId)),
    unarchiveGroup: (groupId) => run(() => api.unarchiveGroup(groupId)),
    deleteGroup: (groupId) => run(() => api.deleteGroup(groupId)),
  }

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData(): DataValue {
  const value = useContext(DataContext)
  if (!value) throw new Error('useData must be used inside DataProvider')
  return value
}
