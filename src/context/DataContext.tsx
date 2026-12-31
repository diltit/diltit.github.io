import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { api } from '../lib/api'
import { messageFrom } from '../lib/errors'
import type {
  DishInput,
  DishSaveResult,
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
  SnapshotPart,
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
  refresh: (parts?: SnapshotPart[]) => Promise<void>
  saveRestaurant: (input: RestaurantInput, id?: string) => Promise<Restaurant>
  deleteRestaurant: (id: string) => Promise<void>
  saveDish: (input: DishInput, id?: string) => Promise<DishSaveResult>
  linkDishRecommendation: (dishId: string, kind: 'direct' | 'group', recommendationId: string) => Promise<void>
  thankRecommender: (dishId: string) => Promise<void>
  markNotificationRead: (id: string) => Promise<void>
  markAllNotificationsRead: () => Promise<void>
  deleteDish: (id: string) => Promise<void>
  sendFriendRequest: (handle: string) => Promise<void>
  sendFriendRequestToUser: (userId: string) => Promise<void>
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

  const refresh = useCallback(async (parts?: SnapshotPart[]) => {
    const seq = ++refreshSeq.current
    const requestedUserId = userIdRef.current
    if (!requestedUserId) {
      setSnapshot(emptySnapshot)
      setLoadError(null)
      setLoaded(true)
      return
    }
    try {
      const next = await api.loadSnapshot(parts)
      if (seq !== refreshSeq.current || userIdRef.current !== requestedUserId) return
      setSnapshot((current) => (parts ? mergeSnapshot(current, next, parts) : next))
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

  useEffect(() => {
    if (!userId) return
    const tick = () => {
      void refresh(['notifications'])
    }
    const timer = window.setInterval(tick, 45000)
    window.addEventListener('focus', tick)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [userId, refresh])

  const saveRestaurant = useCallback(
    async (input: RestaurantInput, id?: string) => {
      const saved = await api.saveRestaurant(input, id)
      await refresh(['restaurants', 'dishes'])
      return saved
    },
    [refresh],
  )

  const run = useCallback(
    async (action: () => Promise<void>, parts: SnapshotPart[]) => {
      await action()
      await refresh(parts)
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
  }, [snapshot.groupMembers, snapshot.groups, user])

  const value = useMemo<DataValue>(
    () => ({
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
      deleteRestaurant: (id) => run(() => api.deleteRestaurant(id), ['restaurants', 'dishes', 'recommendations', 'wantToTry', 'groupRecommendations']),
      saveDish: async (input, id) => {
        const result = await api.saveDish(input, id)
        await refresh(['dishes', 'notifications'])
        return result
      },
      linkDishRecommendation: (dishId, kind, recommendationId) =>
        run(() => api.linkDishRecommendation(dishId, kind, recommendationId), ['dishes', 'notifications']),
      thankRecommender: (dishId) => run(() => api.thankRecommender(dishId), ['dishes', 'notifications']),
      markNotificationRead: (id) => run(() => api.markNotificationRead(id), ['notifications']),
      markAllNotificationsRead: () => run(() => api.markAllNotificationsRead(), ['notifications']),
      deleteDish: (id) => run(() => api.deleteDish(id), ['dishes', 'recommendations', 'groupRecommendations', 'notifications']),
      sendFriendRequest: (handle) => run(() => api.sendFriendRequest(handle), ['friendships']),
      sendFriendRequestToUser: (userId) => run(() => api.sendFriendRequestToUser(userId), ['friendships']),
      acceptFriendRequest: (id) => run(() => api.acceptFriendRequest(id), ['friendships', 'dishes']),
      removeFriendship: (id) => run(() => api.removeFriendship(id), ['friendships', 'dishes']),
      sendRecommendation: (input) => run(() => api.sendRecommendation(input), ['recommendations']),
      dismissRecommendation: (id) => run(() => api.dismissRecommendation(id), ['recommendations']),
      saveWantToTry: (input) => run(() => api.saveWantToTry(input), ['wantToTry']),
      removeWantToTry: (id) => run(() => api.removeWantToTry(id), ['wantToTry']),
      createGroup: async (input) => {
        const saved = await api.createGroup(input)
        await refresh(['groups', 'groupMembers'])
        return saved
      },
      requestToJoin: (groupId) => run(() => api.requestToJoin(groupId), ['groupMembers']),
      reviewJoinRequest: (memberId, decision) => run(() => api.reviewJoinRequest(memberId, decision), ['groupMembers', 'dishes']),
      removeGroupMember: (memberId) => run(() => api.removeGroupMember(memberId), ['groupMembers', 'dishes']),
      promoteGroupMember: (memberId) => run(() => api.promoteGroupMember(memberId), ['groupMembers']),
      leaveGroup: (groupId) => run(() => api.leaveGroup(groupId), ['groupMembers', 'groups', 'dishes', 'groupRecommendations']),
      sendGroupRecommendation: (input) => run(() => api.sendGroupRecommendation(input), ['groupRecommendations']),
      archiveGroup: (groupId) => run(() => api.archiveGroup(groupId), ['groups', 'groupMembers', 'dishes']),
      unarchiveGroup: (groupId) => run(() => api.unarchiveGroup(groupId), ['groups', 'groupMembers', 'dishes']),
      deleteGroup: (groupId) => run(() => api.deleteGroup(groupId), ['groups', 'groupMembers', 'groupRecommendations', 'dishes']),
    }),
    [
      snapshot,
      loaded,
      loadError,
      friends,
      incomingRequests,
      outgoingRequests,
      myGroups,
      adminJoinRequests,
      refresh,
      saveRestaurant,
      run,
    ],
  )

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData(): DataValue {
  const value = useContext(DataContext)
  if (!value) throw new Error('useData must be used inside DataProvider')
  return value
}

function mergeSnapshot(current: Snapshot, next: Snapshot, parts: SnapshotPart[]): Snapshot {
  return {
    restaurants: parts.includes('restaurants') ? next.restaurants : current.restaurants,
    dishes: parts.includes('dishes') ? next.dishes : current.dishes,
    friendships: parts.includes('friendships') ? next.friendships : current.friendships,
    recommendations: parts.includes('recommendations') ? next.recommendations : current.recommendations,
    wantToTry: parts.includes('wantToTry') ? next.wantToTry : current.wantToTry,
    groups: parts.includes('groups') ? next.groups : current.groups,
    groupMembers: parts.includes('groupMembers') ? next.groupMembers : current.groupMembers,
    groupRecommendations: parts.includes('groupRecommendations') ? next.groupRecommendations : current.groupRecommendations,
    notifications: parts.includes('notifications') ? next.notifications : current.notifications,
  }
}
