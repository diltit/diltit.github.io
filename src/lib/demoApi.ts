import type { AdminDashboard, AppApi, DishEntry, FoodGroup, Friendship, FriendSuggestion, GroupMember, GroupRecommendation, InviteAcceptResult, Profile, PublicProfile, RankId, Recommendation, Restaurant, Snapshot, WantToTry } from '../types'
import { colorFromHandle } from './constants'
import { AppError } from './errors'
import { sameDishName } from './format'
import { blobToDataUrl } from './avatarImage'
import { GROUP_CREATION_LIMIT, isActiveGroup, normalizeGroupName } from './groups'
import { normalizeInviteToken, resolveInviteAccept } from './invites'
import { sameRestaurantPlace } from './restaurants'
import { demoMonthlyExplorers, dishSaveResult, recomputeDemoRewards, seedDemoNotifications } from './demoRewards'
import { createSeed, DEMO_INVITE_TOKENS, type DemoState, type DemoUser } from './sampleData'
import { peopleYouMayKnow } from './suggestions'
import { validateDish, validateEmail, validateGroup, validateGroupRecommendation, validatePassword, validateProfile, validateRecommendation, validateRestaurant, validateSignUp, validateWantToTry } from './validate'

export const DEMO_STORAGE_KEY = 'diltit.demo.v4'

function nowIso(): string {
  return new Date().toISOString()
}

function load(): DemoState {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY)
    if (!raw) return persist(createSeed())
    const parsed: unknown = JSON.parse(raw)
    if (!isState(parsed)) return persist(createSeed())
    return migrateState(parsed)
  } catch {
    return persist(createSeed())
  }
}

function persist(state: DemoState): DemoState {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state))
  } catch (error) {
    if (error instanceof DOMException && (error.name === 'QuotaExceededError' || error.code === 22)) {
      throw new AppError('This browser is out of space for Demo Mode. Remove a photo or reset the sample notebook.')
    }
    throw error
  }
  return state
}

function migrateState(state: DemoState): DemoState {
  for (const user of state.users) {
    if (typeof user.isAdmin !== 'boolean') {
      user.isAdmin = user.id === '11111111-1111-4111-8111-111111111111'
    }
  }
  for (const group of state.groups) {
    if (group.archivedAt === undefined) {
      group.archivedAt = null
    }
  }
  if (!state.inviteTokens || typeof state.inviteTokens !== 'object') {
    state.inviteTokens = {}
  }
  if (!state.dismissedSuggestions || typeof state.dismissedSuggestions !== 'object') {
    state.dismissedSuggestions = {}
  }
  if (!Array.isArray(state.notifications)) {
    state.notifications = []
  }
  for (const user of state.users) {
    if (typeof user.points !== 'number') {
      user.points = 0
    }
    if (user.rank === undefined) {
      user.rank = null
    }
  }
  for (const dish of state.dishes) {
    if (dish.matchedRecommendationId === undefined) dish.matchedRecommendationId = null
    if (dish.matchedGroupRecommendationId === undefined) dish.matchedGroupRecommendationId = null
    if (dish.recommenderId === undefined) dish.recommenderId = null
    if (dish.thankedAt === undefined) dish.thankedAt = null
  }
  const seed = createSeed()
  for (const user of seed.users) {
    if (!state.users.some((item) => item.id === user.id)) {
      state.users.push(user)
    }
  }
  for (const friendship of seed.friendships) {
    if (!state.friendships.some((item) => item.id === friendship.id)) {
      const pairExists = state.friendships.some(
        (item) =>
          (item.requesterId === friendship.requesterId && item.addresseeId === friendship.addresseeId) ||
          (item.requesterId === friendship.addresseeId && item.addresseeId === friendship.requesterId),
      )
      if (!pairExists) {
        state.friendships.push(friendship)
      }
    }
  }
  for (const user of state.users) {
    if (!normalizeInviteToken(state.inviteTokens[user.id])) {
      state.inviteTokens[user.id] = DEMO_INVITE_TOKENS[user.id] ?? randomInviteToken()
    }
  }
  recomputeDemoRewards(state)
  seedDemoNotifications(state)
  return persist(state)
}

function isState(value: unknown): value is DemoState {
  if (!value || typeof value !== 'object') return false
  const state = value as Partial<DemoState>
  return (
    Array.isArray(state.users) &&
    Array.isArray(state.restaurants) &&
    Array.isArray(state.dishes) &&
    Array.isArray(state.friendships) &&
    Array.isArray(state.recommendations) &&
    Array.isArray(state.wantToTry) &&
    Array.isArray(state.groups) &&
    Array.isArray(state.groupMembers) &&
    Array.isArray(state.groupRecommendations)
  )
}

function randomInviteToken(): string {
  const bytes = new Uint8Array(18)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function publicProfiles(state: DemoState): Record<string, PublicProfile> {
  return Object.fromEntries(state.users.map((user) => [user.id, toPublic(user)]))
}

function requireUser(state: DemoState): DemoUser {
  const user = state.users.find((item) => item.id === state.sessionUserId)
  if (!user) throw new AppError('Please sign in again.')
  return user
}

function toProfile(user: DemoUser): Profile {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    handle: user.handle,
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl ?? null,
    isAdmin: Boolean(user.isAdmin),
    createdAt: user.createdAt,
    rank: user.rank,
    points: user.points,
  }
}

function toPublic(user: DemoUser): PublicProfile {
  return {
    id: user.id,
    displayName: user.displayName,
    handle: user.handle,
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl ?? null,
    rank: user.rank,
    points: user.points,
  }
}

function areFriends(state: DemoState, a: string, b: string): boolean {
  return state.friendships.some(
    (friendship) =>
      friendship.status === 'accepted' &&
      ((friendship.requesterId === a && friendship.addresseeId === b) ||
        (friendship.requesterId === b && friendship.addresseeId === a)),
  )
}

function sharesGroup(state: DemoState, a: string, b: string): boolean {
  if (a === b) return false
  const activeIds = new Set(state.groups.filter((group) => isActiveGroup(group)).map((group) => group.id))
  const mine = new Set(
    state.groupMembers
      .filter((member) => member.userId === a && member.status === 'approved' && activeIds.has(member.groupId))
      .map((member) => member.groupId),
  )
  return state.groupMembers.some((member) => member.userId === b && member.status === 'approved' && mine.has(member.groupId))
}

function requireAdmin(state: DemoState): DemoUser {
  const user = requireUser(state)
  if (!user.isAdmin) throw new AppError('Only a site admin can do that.')
  return user
}

function canSeeGroup(state: DemoState, user: DemoUser, group: FoodGroup): boolean {
  if (isActiveGroup(group) || user.isAdmin || group.createdBy === user.id) return true
  return state.groupMembers.some((member) => member.groupId === group.id && member.userId === user.id && member.status === 'approved')
}

function activeCreatedCount(state: DemoState, userId: string): number {
  return state.groups.filter((group) => group.createdBy === userId && isActiveGroup(group)).length
}

function assertUniqueActiveName(state: DemoState, name: string, ignoreId?: string) {
  const normalized = normalizeGroupName(name)
  const clash = state.groups.find((group) => group.id !== ignoreId && isActiveGroup(group) && normalizeGroupName(group.name) === normalized)
  if (clash) throw new AppError('A group with that name already exists. Request to join it instead of creating another.')
}

function isApprovedMember(state: DemoState, groupId: string, userId: string): boolean {
  return state.groupMembers.some((member) => member.groupId === groupId && member.userId === userId && member.status === 'approved')
}

function isGroupAdmin(state: DemoState, groupId: string, userId: string): boolean {
  return state.groupMembers.some(
    (member) => member.groupId === groupId && member.userId === userId && member.role === 'admin' && member.status === 'approved',
  )
}

function canSeeDish(state: DemoState, viewerId: string, ownerId: string): boolean {
  return viewerId === ownerId || areFriends(state, viewerId, ownerId) || sharesGroup(state, viewerId, ownerId)
}

function canSeeMember(state: DemoState, viewerId: string, member: GroupMember): boolean {
  if (member.userId === viewerId) return true
  const viewer = state.users.find((user) => user.id === viewerId)
  if (viewer?.isAdmin) return true
  const group = state.groups.find((item) => item.id === member.groupId)
  if (group?.createdBy === viewerId) return true
  if (isGroupAdmin(state, member.groupId, viewerId)) return true
  return member.status === 'approved' && isApprovedMember(state, member.groupId, viewerId)
}

function restaurantHasOtherPeoplesActivity(state: DemoState, restaurantId: string, ownerId: string): boolean {
  return (
    state.dishes.some((dish) => dish.restaurantId === restaurantId && dish.userId !== ownerId) ||
    state.recommendations.some(
      (recommendation) =>
        recommendation.restaurantId === restaurantId &&
        recommendation.fromUserId !== ownerId &&
        recommendation.toUserId !== ownerId,
    ) ||
    state.wantToTry.some((item) => item.restaurantId === restaurantId && item.userId !== ownerId) ||
    state.groupRecommendations.some((item) => item.restaurantId === restaurantId && item.fromUserId !== ownerId)
  )
}

function buildSnapshot(state: DemoState, userId: string): Snapshot {
  const users = new Map(state.users.map((user) => [user.id, user]))
  const restaurants = state.restaurants.map((restaurant) => ({
    ...restaurant,
    creator: restaurant.createdBy ? publicOf(users, restaurant.createdBy) : undefined,
  }))
  const restaurantMap = new Map(restaurants.map((restaurant) => [restaurant.id, restaurant]))

  const dishes = state.dishes
    .filter((dish) => canSeeDish(state, userId, dish.userId))
    .map((dish) => ({
      ...dish,
      author: publicOf(users, dish.userId),
      restaurant: restaurantMap.get(dish.restaurantId),
      recommender: dish.recommenderId ? publicOf(users, dish.recommenderId) : undefined,
    }))
    .sort((a, b) => b.triedAt.localeCompare(a.triedAt) || b.createdAt.localeCompare(a.createdAt))

  const friendships = state.friendships
    .filter((friendship) => friendship.requesterId === userId || friendship.addresseeId === userId)
    .map((friendship) => ({
      ...friendship,
      requester: publicOf(users, friendship.requesterId),
      addressee: publicOf(users, friendship.addresseeId),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  const recommendations = state.recommendations
    .filter((recommendation) => recommendation.fromUserId === userId || recommendation.toUserId === userId)
    .map((recommendation) => ({
      ...recommendation,
      fromUser: publicOf(users, recommendation.fromUserId),
      toUser: publicOf(users, recommendation.toUserId),
      restaurant: briefRestaurant(restaurantMap.get(recommendation.restaurantId)),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  const wantToTry = state.wantToTry
    .filter((item) => item.userId === userId)
    .map((item) => ({
      ...item,
      restaurant: briefRestaurant(restaurantMap.get(item.restaurantId)),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  const viewer = state.users.find((user) => user.id === userId)
  const groups = state.groups
    .filter((group) => (viewer ? canSeeGroup(state, viewer, group) : isActiveGroup(group)))
    .map((group) => ({
      ...group,
      archivedAt: group.archivedAt ?? null,
      creator: group.createdBy ? publicOf(users, group.createdBy) : undefined,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))

  const groupMembers = state.groupMembers
    .filter((member) => canSeeMember(state, userId, member))
    .map((member) => ({
      ...member,
      profile: publicOf(users, member.userId),
    }))

  const groupRecommendations = state.groupRecommendations
    .filter((item) => isApprovedMember(state, item.groupId, userId))
    .map((item) => ({
      ...item,
      fromUser: publicOf(users, item.fromUserId),
      restaurant: briefRestaurant(restaurantMap.get(item.restaurantId)),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  restaurants.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const notifications = state.notifications
    .filter((item) => item.userId === userId)
    .map((item) => ({
      ...item,
      actor: item.actorId ? publicOf(users, item.actorId) : undefined,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { restaurants, dishes, friendships, recommendations, wantToTry, groups, groupMembers, groupRecommendations, notifications }
}

function previousRanks(state: DemoState): Map<string, RankId | null> {
  return new Map(state.users.map((user) => [user.id, user.rank]))
}

function refreshRewards(state: DemoState, notifyRankUps = true) {
  const ranks = previousRanks(state)
  recomputeDemoRewards(state, { notifyRankUps, previousRanks: ranks })
}

function publicOf(users: Map<string, DemoUser>, id: string): PublicProfile | undefined {
  const user = users.get(id)
  return user ? toPublic(user) : undefined
}

function briefRestaurant(restaurant: Restaurant | undefined): Recommendation['restaurant'] {
  if (!restaurant) return undefined
  return {
    id: restaurant.id,
    name: restaurant.name,
    cuisine: restaurant.cuisine,
    city: restaurant.city,
    state: restaurant.state,
    neighborhood: restaurant.neighborhood,
  }
}

function findPair(state: DemoState, a: string, b: string): Friendship | undefined {
  return state.friendships.find(
    (friendship) =>
      (friendship.requesterId === a && friendship.addresseeId === b) ||
      (friendship.requesterId === b && friendship.addresseeId === a),
  )
}

export const demoApi = {
  async getSession() {
    const state = load()
    const user = state.users.find((item) => item.id === state.sessionUserId)
    return user ? toProfile(user) : null
  },

  async signIn(email, password) {
    const state = load()
    const user = state.users.find((item) => item.email.toLowerCase() === email.trim().toLowerCase())
    if (!user || user.password !== password) throw new AppError('That email and password didn’t match.')
    state.sessionUserId = user.id
    persist(state)
    return toProfile(user)
  },

  async signUp(input) {
    const clean = validateSignUp(input)
    const state = load()
    if (state.users.some((user) => user.email.toLowerCase() === clean.email)) {
      throw new AppError('An account with that email already exists. Try signing in.')
    }
    if (state.users.some((user) => user.handle === clean.handle)) throw new AppError('That @handle is already taken.')
    const user: DemoUser = {
      id: crypto.randomUUID(),
      email: clean.email,
      password: input.password,
      displayName: clean.displayName,
      handle: clean.handle,
      avatarColor: colorFromHandle(clean.handle),
      avatarUrl: null,
      isAdmin: false,
      createdAt: nowIso(),
      points: 0,
      rank: null,
    }
    state.users.push(user)
    state.inviteTokens[user.id] = randomInviteToken()
    persist(state)
    return { profile: null, needsConfirmation: true }
  },

  async signOut() {
    const state = load()
    state.sessionUserId = null
    persist(state)
  },

  async requestPasswordReset(email) {
    validateEmail(email)
    throw new AppError('Demo Mode does not send email. Every sample password is demo.')
  },

  async updatePassword(password) {
    const clean = validatePassword(password)
    const state = load()
    const user = requireUser(state)
    user.password = clean
    persist(state)
    return toProfile(user)
  },

  async updateProfile(input) {
    const clean = validateProfile(input)
    const state = load()
    const user = requireUser(state)
    if (state.users.some((item) => item.handle === clean.handle && item.id !== user.id)) {
      throw new AppError('That @handle is already taken.')
    }
    user.displayName = clean.displayName
    user.handle = clean.handle
    user.avatarColor = clean.avatarColor
    persist(state)
    return toProfile(user)
  },

  async uploadAvatar(image) {
    const state = load()
    const user = requireUser(state)
    user.avatarUrl = await blobToDataUrl(image)
    persist(state)
    return toProfile(user)
  },

  async removeAvatar() {
    const state = load()
    const user = requireUser(state)
    user.avatarUrl = null
    persist(state)
    return toProfile(user)
  },

  async loadSnapshot() {
    const state = load()
    const user = requireUser(state)
    refreshRewards(state, false)
    persist(state)
    return buildSnapshot(state, user.id)
  },

  async saveRestaurant(input, id) {
    const clean = validateRestaurant(input)
    const state = load()
    const user = requireUser(state)
    const duplicate = state.restaurants.find(
      (restaurant) => restaurant.id !== id && sameRestaurantPlace(restaurant, clean),
    )
    if (duplicate) throw new AppError(`${duplicate.name} is already on the list. Open that place instead of adding it twice.`)
    const stamp = nowIso()
    if (id) {
      const existing = state.restaurants.find((restaurant) => restaurant.id === id)
      if (!existing) throw new AppError('That restaurant is gone.')
      if (existing.createdBy !== user.id) throw new AppError('You can only edit a restaurant you added.')
      existing.name = clean.name
      existing.cuisine = clean.cuisine
      existing.city = clean.city
      existing.state = clean.state
      existing.notes = clean.notes
      existing.latitude = clean.latitude ?? existing.latitude
      existing.longitude = clean.longitude ?? existing.longitude
      existing.updatedAt = stamp
      persist(state)
      return { ...existing }
    }
    const restaurant: Restaurant = {
      id: crypto.randomUUID(),
      createdBy: user.id,
      name: clean.name,
      cuisine: clean.cuisine,
      city: clean.city,
      state: clean.state,
      notes: clean.notes,
      neighborhood: '',
      latitude: clean.latitude ?? null,
      longitude: clean.longitude ?? null,
      createdAt: stamp,
      updatedAt: stamp,
    }
    state.restaurants.push(restaurant)
    refreshRewards(state)
    persist(state)
    return restaurant
  },

  async deleteRestaurant(id) {
    const state = load()
    const user = requireUser(state)
    const existing = state.restaurants.find((restaurant) => restaurant.id === id)
    if (!existing) return
    if (existing.createdBy !== user.id) throw new AppError('You can only delete a restaurant you added.')
    if (restaurantHasOtherPeoplesActivity(state, id, user.id)) {
      throw new AppError(
        'Other people still have dishes, recommendations, or saved items at this place. You can edit it, but you cannot delete it.',
      )
    }
    state.restaurants = state.restaurants.filter((restaurant) => restaurant.id !== id)
    state.dishes = state.dishes.filter((dish) => dish.restaurantId !== id)
    state.recommendations = state.recommendations.filter((recommendation) => recommendation.restaurantId !== id)
    state.wantToTry = state.wantToTry.filter((item) => item.restaurantId !== id)
    state.groupRecommendations = state.groupRecommendations.filter((item) => item.restaurantId !== id)
    refreshRewards(state, false)
    persist(state)
  },

  async saveDish(input, id) {
    const clean = validateDish(input)
    const state = load()
    const user = requireUser(state)
    if (!state.restaurants.some((restaurant) => restaurant.id === clean.restaurantId)) {
      throw new AppError('That restaurant is gone.')
    }
    const stamp = nowIso()
    if (id) {
      const existing = state.dishes.find((dish) => dish.id === id)
      if (!existing || existing.userId !== user.id) throw new AppError('You can only edit a dish you logged.')
      Object.assign(existing, clean, { updatedAt: stamp })
      refreshRewards(state)
      persist(state)
      return { id: existing.id, match: null, nearbyRecs: [] }
    }
    const dish: DishEntry = {
      id: crypto.randomUUID(),
      userId: user.id,
      ...clean,
      matchedRecommendationId: null,
      matchedGroupRecommendationId: null,
      recommenderId: null,
      thankedAt: null,
      createdAt: stamp,
      updatedAt: stamp,
    }
    state.dishes.push(dish)
    refreshRewards(state)
    const saved = state.dishes.find((item) => item.id === dish.id) ?? dish
    if (saved.recommenderId) {
      const recommender = state.users.find((item) => item.id === saved.recommenderId)
      const verb = saved.verdict === 'loved' ? 'loved it' : saved.verdict === 'liked' ? 'liked it' : 'tried it'
      state.notifications.unshift({
        id: crypto.randomUUID(),
        userId: saved.recommenderId,
        kind: 'rec_tried',
        title: `${user.displayName} tried your ${saved.dishName} and ${verb}`,
        body: '',
        actorId: user.id,
        payload: { dish_entry_id: saved.id, restaurant_id: saved.restaurantId, dish_name: saved.dishName, verdict: saved.verdict },
        readAt: null,
        createdAt: stamp,
      })
      void recommender
    }
    persist(state)
    return dishSaveResult(state, saved)
  },

  async deleteDish(id) {
    const state = load()
    const user = requireUser(state)
    const existing = state.dishes.find((dish) => dish.id === id)
    if (!existing) return
    if (existing.userId !== user.id) throw new AppError('You can only delete a dish you logged.')
    state.dishes = state.dishes.filter((dish) => dish.id !== id)
    refreshRewards(state, false)
    for (const recommendation of state.recommendations) {
      if (recommendation.dishEntryId === id) recommendation.dishEntryId = null
    }
    for (const recommendation of state.groupRecommendations) {
      if (recommendation.dishEntryId === id) recommendation.dishEntryId = null
    }
    persist(state)
  },

  async sendFriendRequest(handle) {
    const cleanHandle = handle.trim().replace(/^@+/, '').toLowerCase()
    if (!/^[a-z0-9_]{3,20}$/.test(cleanHandle)) {
      throw new AppError('Handles are 3–20 characters: letters, numbers, and underscores.')
    }
    const state = load()
    const user = requireUser(state)
    const other = state.users.find((item) => item.handle === cleanHandle)
    if (!other) throw new AppError(`No one with @${cleanHandle} is here yet.`)
    if (other.id === user.id) throw new AppError('That’s you — no need to add yourself.')
    const existing = findPair(state, user.id, other.id)
    if (existing?.status === 'accepted') throw new AppError(`You’re already friends with @${other.handle}.`)
    if (existing?.requesterId === user.id) throw new AppError('You already sent that request.')
    if (existing) throw new AppError('They already asked you. Accept the request instead.')
    const stamp = nowIso()
    state.friendships.push({
      id: crypto.randomUUID(),
      requesterId: user.id,
      addresseeId: other.id,
      status: 'pending',
      createdAt: stamp,
      updatedAt: stamp,
    })
    persist(state)
  },

  async sendFriendRequestToUser(userId) {
    const state = load()
    const other = state.users.find((item) => item.id === userId)
    if (!other) throw new AppError('That person is gone.')
    await demoApi.sendFriendRequest(other.handle)
  },

  async getOrCreateMyInvite() {
    const state = load()
    const user = requireUser(state)
    const existing = normalizeInviteToken(state.inviteTokens[user.id])
    if (existing) return existing
    const token = DEMO_INVITE_TOKENS[user.id] ?? randomInviteToken()
    state.inviteTokens[user.id] = token
    persist(state)
    return token
  },

  async resetMyInvite() {
    const state = load()
    const user = requireUser(state)
    const token = randomInviteToken()
    state.inviteTokens[user.id] = token
    persist(state)
    return token
  },

  async lookupFriendInvite(token) {
    const clean = normalizeInviteToken(token)
    if (!clean) return null
    const state = load()
    const ownerId = Object.entries(state.inviteTokens).find(([, value]) => value === clean)?.[0]
    const owner = ownerId ? state.users.find((user) => user.id === ownerId) : undefined
    return owner ? toPublic(owner) : null
  },

  async acceptFriendInvite(token) {
    const state = load()
    const user = requireUser(state)
    const result: InviteAcceptResult = resolveInviteAccept({
      token,
      meId: user.id,
      invites: state.inviteTokens,
      friendships: state.friendships,
      profiles: publicProfiles(state),
    })
    if (result.status === 'accepted' && result.inviter) {
      const friendship = findPair(state, user.id, result.inviter.id)
      if (friendship && friendship.addresseeId === user.id && friendship.status === 'pending') {
        friendship.status = 'accepted'
        friendship.updatedAt = nowIso()
        persist(state)
      }
    }
    if (result.status === 'requested' && result.inviter) {
      state.notifications.unshift({
        id: crypto.randomUUID(),
        userId: result.inviter.id,
        kind: 'invite_accepted',
        title: `${user.displayName} used your invite link`,
        body: 'They sent you a friend request.',
        actorId: user.id,
        payload: { from_user_id: user.id },
        readAt: null,
        createdAt: nowIso(),
      })
      const stamp = nowIso()
      state.friendships.push({
        id: crypto.randomUUID(),
        requesterId: user.id,
        addresseeId: result.inviter.id,
        status: 'pending',
        createdAt: stamp,
        updatedAt: stamp,
      })
      persist(state)
    }
    return result
  },

  async listFriendSuggestions() {
    const state = load()
    const user = requireUser(state)
    const suggestions: FriendSuggestion[] = peopleYouMayKnow({
      meId: user.id,
      friendships: state.friendships,
      profiles: state.users.map(toPublic),
      dismissedIds: state.dismissedSuggestions[user.id] ?? [],
    })
    return suggestions
  },

  async dismissFriendSuggestion(userId) {
    const state = load()
    const user = requireUser(state)
    if (userId === user.id) throw new AppError('Pick someone else.')
    const current = new Set(state.dismissedSuggestions[user.id] ?? [])
    current.add(userId)
    state.dismissedSuggestions[user.id] = [...current]
    persist(state)
  },

  async acceptFriendRequest(id) {
    const state = load()
    const user = requireUser(state)
    const friendship = state.friendships.find((item) => item.id === id)
    if (!friendship || friendship.addresseeId !== user.id || friendship.status !== 'pending') {
      throw new AppError('That request isn’t waiting on you.')
    }
    friendship.status = 'accepted'
    friendship.updatedAt = nowIso()
    state.notifications.unshift({
      id: crypto.randomUUID(),
      userId: friendship.requesterId,
      kind: 'friend_accepted',
      title: `${user.displayName} accepted your friend request`,
      body: '',
      actorId: user.id,
      payload: { friendship_id: friendship.id },
      readAt: null,
      createdAt: nowIso(),
    })
    persist(state)
  },

  async removeFriendship(id) {
    const state = load()
    const user = requireUser(state)
    const friendship = state.friendships.find((item) => item.id === id)
    if (!friendship || (friendship.requesterId !== user.id && friendship.addresseeId !== user.id)) {
      throw new AppError('That friendship is not yours to change.')
    }
    state.friendships = state.friendships.filter((item) => item.id !== id)
    persist(state)
  },

  async sendRecommendation(input) {
    const clean = validateRecommendation(input)
    const state = load()
    const user = requireUser(state)
    if (clean.toUserId === user.id) throw new AppError('Pick a friend, not yourself.')
    if (!areFriends(state, user.id, clean.toUserId)) throw new AppError('You can only recommend a dish to a friend.')
    if (!state.restaurants.some((restaurant) => restaurant.id === clean.restaurantId)) {
      throw new AppError('That restaurant is gone.')
    }
    if (clean.dishEntryId) {
      const dish = state.dishes.find((item) => item.id === clean.dishEntryId)
      if (!dish || dish.userId !== user.id) throw new AppError('You can only attach a dish you logged.')
    }
    const recommendation: Recommendation = {
      id: crypto.randomUUID(),
      fromUserId: user.id,
      toUserId: clean.toUserId,
      restaurantId: clean.restaurantId,
      dishName: clean.dishName,
      note: clean.note,
      dishEntryId: clean.dishEntryId,
      createdAt: nowIso(),
    }
    state.recommendations.push(recommendation)
    refreshRewards(state)
    persist(state)
  },

  async dismissRecommendation(id) {
    const state = load()
    const user = requireUser(state)
    const recommendation = state.recommendations.find((item) => item.id === id)
    if (!recommendation || (recommendation.fromUserId !== user.id && recommendation.toUserId !== user.id)) {
      throw new AppError('That recommendation is not yours.')
    }
    state.recommendations = state.recommendations.filter((item) => item.id !== id)
    for (const item of state.wantToTry) {
      if (item.recommendationId === id) item.recommendationId = null
    }
    persist(state)
  },

  async saveWantToTry(input) {
    const clean = validateWantToTry(input)
    const state = load()
    const user = requireUser(state)
    if (!state.restaurants.some((restaurant) => restaurant.id === clean.restaurantId)) {
      throw new AppError('That restaurant is gone.')
    }
    if (
      state.wantToTry.some(
        (item) =>
          item.userId === user.id &&
          item.restaurantId === clean.restaurantId &&
          sameDishName(item.dishName, clean.dishName),
      )
    ) {
      throw new AppError('That dish is already on your Want to Try list.')
    }
    if (clean.recommendationId) {
      const recommendation = state.recommendations.find((item) => item.id === clean.recommendationId)
      if (!recommendation || recommendation.toUserId !== user.id) {
        throw new AppError('That recommendation is not yours to save.')
      }
    }
    const item: WantToTry = {
      id: crypto.randomUUID(),
      userId: user.id,
      restaurantId: clean.restaurantId,
      dishName: clean.dishName,
      note: clean.note,
      recommendationId: clean.recommendationId ?? null,
      createdAt: nowIso(),
    }
    state.wantToTry.push(item)
    persist(state)
  },

  async removeWantToTry(id) {
    const state = load()
    const user = requireUser(state)
    const item = state.wantToTry.find((entry) => entry.id === id)
    if (!item) return
    if (item.userId !== user.id) throw new AppError('That item is not on your list.')
    state.wantToTry = state.wantToTry.filter((entry) => entry.id !== id)
    persist(state)
  },

  async createGroup(input) {
    const clean = validateGroup(input)
    const state = load()
    const user = requireUser(state)
    assertUniqueActiveName(state, clean.name)
    if (!user.isAdmin && activeCreatedCount(state, user.id) >= GROUP_CREATION_LIMIT) {
      throw new AppError('You can keep at most 10 active groups. Archive one before creating another.')
    }
    const stamp = nowIso()
    const group: FoodGroup = {
      id: crypto.randomUUID(),
      createdBy: user.id,
      ...clean,
      archivedAt: null,
      createdAt: stamp,
      updatedAt: stamp,
    }
    const membership: GroupMember = {
      id: crypto.randomUUID(),
      groupId: group.id,
      userId: user.id,
      role: 'admin',
      status: 'approved',
      createdAt: stamp,
      updatedAt: stamp,
    }
    state.groups.push(group)
    state.groupMembers.push(membership)
    persist(state)
    return group
  },

  async requestToJoin(groupId) {
    const state = load()
    const user = requireUser(state)
    const group = state.groups.find((item) => item.id === groupId)
    if (!group) throw new AppError('That group is gone.')
    if (!isActiveGroup(group)) throw new AppError('That group is archived.')
    const existing = state.groupMembers.find((member) => member.groupId === groupId && member.userId === user.id)
    if (existing?.status === 'approved') throw new AppError('You’re already in this group.')
    if (existing?.status === 'pending') throw new AppError('You already asked to join.')
    const stamp = nowIso()
    if (existing) {
      existing.status = 'pending'
      existing.role = 'member'
      existing.updatedAt = stamp
      persist(state)
      return
    }
    state.groupMembers.push({
      id: crypto.randomUUID(),
      groupId,
      userId: user.id,
      role: 'member',
      status: 'pending',
      createdAt: stamp,
      updatedAt: stamp,
    })
    persist(state)
  },

  async reviewJoinRequest(memberId, decision) {
    const state = load()
    const user = requireUser(state)
    const member = state.groupMembers.find((item) => item.id === memberId)
    if (!member || member.status !== 'pending') throw new AppError('That request isn’t waiting on you.')
    if (member.userId === user.id || !isGroupAdmin(state, member.groupId, user.id)) {
      throw new AppError('Only a group admin can review that request.')
    }
    member.status = decision
    member.role = 'member'
    member.updatedAt = nowIso()
    if (decision === 'approved') {
      const group = state.groups.find((item) => item.id === member.groupId)
      state.notifications.unshift({
        id: crypto.randomUUID(),
        userId: member.userId,
        kind: 'group_join_accepted',
        title: `You joined ${group?.name ?? 'a group'}`,
        body: '',
        actorId: user.id,
        payload: { group_id: member.groupId },
        readAt: null,
        createdAt: nowIso(),
      })
    }
    persist(state)
  },

  async removeGroupMember(memberId) {
    const state = load()
    const user = requireUser(state)
    const member = state.groupMembers.find((item) => item.id === memberId)
    if (!member) return
    if (member.userId === user.id || !isGroupAdmin(state, member.groupId, user.id)) {
      throw new AppError('You can only remove a member of a group you admin.')
    }
    assertKeepsAdmin(state, member)
    state.groupMembers = state.groupMembers.filter((item) => item.id !== memberId)
    persist(state)
  },

  async promoteGroupMember(memberId) {
    const state = load()
    const user = requireUser(state)
    const member = state.groupMembers.find((item) => item.id === memberId)
    if (!member || member.status !== 'approved') throw new AppError('Promote someone who has already joined.')
    if (member.userId === user.id || !isGroupAdmin(state, member.groupId, user.id)) {
      throw new AppError('Only a group admin can promote a member.')
    }
    member.role = 'admin'
    member.updatedAt = nowIso()
    persist(state)
  },

  async leaveGroup(groupId) {
    const state = load()
    const user = requireUser(state)
    const member = state.groupMembers.find((item) => item.groupId === groupId && item.userId === user.id)
    if (!member) return
    assertKeepsAdmin(state, member)
    state.groupMembers = state.groupMembers.filter((item) => item.id !== member.id)
    persist(state)
  },

  async sendGroupRecommendation(input) {
    const clean = validateGroupRecommendation(input)
    const state = load()
    const user = requireUser(state)
    if (!isApprovedMember(state, clean.groupId, user.id)) throw new AppError('Join the group before you recommend a dish there.')
    if (!state.restaurants.some((restaurant) => restaurant.id === clean.restaurantId)) {
      throw new AppError('That restaurant is gone.')
    }
    if (clean.dishEntryId) {
      const dish = state.dishes.find((item) => item.id === clean.dishEntryId)
      if (!dish || dish.userId !== user.id) throw new AppError('You can only attach a dish you logged.')
    }
    const recommendation: GroupRecommendation = {
      id: crypto.randomUUID(),
      groupId: clean.groupId,
      fromUserId: user.id,
      restaurantId: clean.restaurantId,
      dishName: clean.dishName,
      note: clean.note,
      dishEntryId: clean.dishEntryId,
      createdAt: nowIso(),
    }
    state.groupRecommendations.push(recommendation)
    refreshRewards(state)
    persist(state)
  },

  async archiveGroup(groupId) {
    const state = load()
    const user = requireUser(state)
    const group = state.groups.find((item) => item.id === groupId)
    if (!group) throw new AppError('That group is gone.')
    if (!user.isAdmin && !isGroupAdmin(state, groupId, user.id)) {
      throw new AppError('Only a group admin can archive or restore this group.')
    }
    group.archivedAt = group.archivedAt ?? nowIso()
    group.updatedAt = nowIso()
    persist(state)
  },

  async unarchiveGroup(groupId) {
    const state = load()
    const user = requireUser(state)
    const group = state.groups.find((item) => item.id === groupId)
    if (!group) throw new AppError('That group is gone.')
    if (!user.isAdmin && !isGroupAdmin(state, groupId, user.id)) {
      throw new AppError('Only a group admin can archive or restore this group.')
    }
    assertUniqueActiveName(state, group.name, group.id)
    if (group.createdBy && !user.isAdmin && !state.users.find((item) => item.id === group.createdBy)?.isAdmin) {
      if (activeCreatedCount(state, group.createdBy) >= GROUP_CREATION_LIMIT) {
        throw new AppError('You can keep at most 10 active groups. Archive one before creating another.')
      }
    }
    group.archivedAt = null
    group.updatedAt = nowIso()
    persist(state)
  },

  async deleteGroup(groupId) {
    const state = load()
    const user = requireUser(state)
    const group = state.groups.find((item) => item.id === groupId)
    if (!group) return
    if (!user.isAdmin && !isGroupAdmin(state, groupId, user.id)) {
      throw new AppError('Only a group admin can delete this group.')
    }
    state.groups = state.groups.filter((item) => item.id !== groupId)
    state.groupMembers = state.groupMembers.filter((item) => item.groupId !== groupId)
    state.groupRecommendations = state.groupRecommendations.filter((item) => item.groupId !== groupId)
    persist(state)
  },

  async getAdminDashboard() {
    const state = load()
    requireAdmin(state)
    return buildAdminDashboard(state)
  },

  async manageAdminGroup(groupId, action, name) {
    const state = load()
    requireAdmin(state)
    const group = state.groups.find((item) => item.id === groupId)
    if (!group) throw new AppError('That group is gone.')
    if (action === 'rename') {
      const clean = (name ?? '').trim()
      if (!clean) throw new AppError('Add a group name.')
      if (clean.length > 60) throw new AppError('Keep the group name under 60 characters.')
      if (isActiveGroup(group)) assertUniqueActiveName(state, clean, group.id)
      group.name = clean
      group.updatedAt = nowIso()
      persist(state)
      return
    }
    if (action === 'archive') {
      group.archivedAt = group.archivedAt ?? nowIso()
      group.updatedAt = nowIso()
      persist(state)
      return
    }
    if (action === 'unarchive') {
      assertUniqueActiveName(state, group.name, group.id)
      group.archivedAt = null
      group.updatedAt = nowIso()
      persist(state)
      return
    }
    if (action === 'delete') {
      state.groups = state.groups.filter((item) => item.id !== groupId)
      state.groupMembers = state.groupMembers.filter((item) => item.groupId !== groupId)
      state.groupRecommendations = state.groupRecommendations.filter((item) => item.groupId !== groupId)
      persist(state)
      return
    }
    throw new AppError('Pick rename, archive, unarchive, or delete.')
  },

  async linkDishRecommendation(dishId, kind, recommendationId) {
    const state = load()
    const user = requireUser(state)
    const dish = state.dishes.find((item) => item.id === dishId && item.userId === user.id)
    if (!dish) throw new AppError('You can only link a dish you logged.')
    if (dish.recommenderId) throw new AppError('This dish is already linked to a recommendation.')
    if (kind === 'direct') {
      const rec = state.recommendations.find((item) => item.id === recommendationId && item.toUserId === user.id)
      if (!rec || rec.restaurantId !== dish.restaurantId) throw new AppError('That recommendation does not match this dish’s restaurant.')
      dish.matchedRecommendationId = rec.id
      dish.matchedGroupRecommendationId = null
      dish.recommenderId = rec.fromUserId
    } else {
      const rec = state.groupRecommendations.find((item) => item.id === recommendationId)
      if (!rec || rec.restaurantId !== dish.restaurantId) throw new AppError('That recommendation does not match this dish’s restaurant.')
      dish.matchedRecommendationId = null
      dish.matchedGroupRecommendationId = rec.id
      dish.recommenderId = rec.fromUserId
    }
    refreshRewards(state)
    persist(state)
  },

  async thankRecommender(dishId) {
    const state = load()
    const user = requireUser(state)
    const dish = state.dishes.find((item) => item.id === dishId && item.userId === user.id)
    if (!dish) throw new AppError('You can only thank someone for a dish you logged.')
    if (!dish.recommenderId) throw new AppError('This dish is not linked to a recommendation.')
    if (dish.thankedAt) return
    dish.thankedAt = nowIso()
    state.notifications.unshift({
      id: crypto.randomUUID(),
      userId: dish.recommenderId,
      kind: 'kudos',
      title: `${user.displayName} thanked you for ${dish.dishName}`,
      body: '',
      actorId: user.id,
      payload: { dish_entry_id: dish.id, restaurant_id: dish.restaurantId, dish_name: dish.dishName },
      readAt: null,
      createdAt: dish.thankedAt,
    })
    refreshRewards(state)
    persist(state)
  },

  async markNotificationRead(id) {
    const state = load()
    const user = requireUser(state)
    const item = state.notifications.find((note) => note.id === id && note.userId === user.id)
    if (item && !item.readAt) item.readAt = nowIso()
    persist(state)
  },

  async markAllNotificationsRead() {
    const state = load()
    const user = requireUser(state)
    const stamp = nowIso()
    for (const item of state.notifications) {
      if (item.userId === user.id && !item.readAt) item.readAt = stamp
    }
    persist(state)
  },

  async listMonthlyExplorers() {
    const state = load()
    const user = requireUser(state)
    refreshRewards(state, false)
    persist(state)
    return demoMonthlyExplorers(state, user.id)
  },

  async resetDemo() {
    persist(createSeed())
  },
} satisfies AppApi

function buildAdminDashboard(state: DemoState): AdminDashboard {
  const users = new Map(state.users.map((user) => [user.id, user]))
  const restaurants = new Map(state.restaurants.map((restaurant) => [restaurant.id, restaurant]))
  const loved = state.dishes.filter((dish) => dish.verdict === 'loved')

  const cityMap = new Map<string, { city: string; state: string; restaurantCount: number; dishCount: number }>()
  for (const restaurant of state.restaurants) {
    if (!restaurant.city.trim()) continue
    const key = `${restaurant.city.trim().toLowerCase()}|${restaurant.state.trim().toLowerCase()}`
    const current = cityMap.get(key) ?? { city: restaurant.city, state: restaurant.state, restaurantCount: 0, dishCount: 0 }
    current.restaurantCount += 1
    cityMap.set(key, current)
  }
  for (const dish of state.dishes) {
    const restaurant = restaurants.get(dish.restaurantId)
    if (!restaurant?.city.trim()) continue
    const key = `${restaurant.city.trim().toLowerCase()}|${restaurant.state.trim().toLowerCase()}`
    const current = cityMap.get(key)
    if (current) current.dishCount += 1
  }

  const restaurantLoved = new Map<string, number>()
  const dishLoved = new Map<string, { dishName: string; restaurantName: string; restaurantId: string; lovedCount: number }>()
  for (const dish of loved) {
    restaurantLoved.set(dish.restaurantId, (restaurantLoved.get(dish.restaurantId) ?? 0) + 1)
    const restaurant = restaurants.get(dish.restaurantId)
    const key = `${dish.dishName.trim().toLowerCase()}|${dish.restaurantId}`
    const current = dishLoved.get(key) ?? {
      dishName: dish.dishName,
      restaurantName: restaurant?.name ?? 'Restaurant',
      restaurantId: dish.restaurantId,
      lovedCount: 0,
    }
    current.lovedCount += 1
    dishLoved.set(key, current)
  }

  const groupLimitUsers = state.users
    .filter((user) => !user.isAdmin)
    .map((user) => ({
      id: user.id,
      displayName: user.displayName,
      handle: user.handle,
      activeGroupCount: activeCreatedCount(state, user.id),
    }))
    .filter((user) => user.activeGroupCount >= 4)
    .sort((a, b) => b.activeGroupCount - a.activeGroupCount || a.displayName.localeCompare(b.displayName))

  return {
    kpis: {
      totalUsers: state.users.length,
      activeLoggers: new Set(state.dishes.map((dish) => dish.userId)).size,
      totalRestaurants: state.restaurants.length,
      totalDishes: state.dishes.length,
      totalRecommendations: state.recommendations.length + state.groupRecommendations.length,
      totalActiveGroups: state.groups.filter((group) => isActiveGroup(group)).length,
    },
    topCities: [...cityMap.values()].sort((a, b) => b.restaurantCount - a.restaurantCount || b.dishCount - a.dishCount).slice(0, 8),
    topRestaurants: [...restaurantLoved.entries()]
      .map(([id, lovedCount]) => {
        const restaurant = restaurants.get(id)
        return {
          id,
          name: restaurant?.name ?? 'Restaurant',
          city: restaurant?.city ?? '',
          state: restaurant?.state ?? '',
          lovedCount,
        }
      })
      .sort((a, b) => b.lovedCount - a.lovedCount || a.name.localeCompare(b.name))
      .slice(0, 8),
    topDishes: [...dishLoved.values()].sort((a, b) => b.lovedCount - a.lovedCount || a.dishName.localeCompare(b.dishName)).slice(0, 8),
    recentSignups: [...state.users]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 8)
      .map((user) => ({ id: user.id, displayName: user.displayName, handle: user.handle, createdAt: user.createdAt })),
    groups: [...state.groups]
      .sort((a, b) => Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt)) || b.createdAt.localeCompare(a.createdAt))
      .map((group) => {
        const creator = group.createdBy ? users.get(group.createdBy) : undefined
        return {
          id: group.id,
          name: group.name,
          city: group.city,
          state: group.state,
          createdAt: group.createdAt,
          archivedAt: group.archivedAt ?? null,
          createdBy: group.createdBy,
          creatorName: creator?.displayName ?? 'Unknown',
          creatorHandle: creator?.handle ?? '',
          memberCount: state.groupMembers.filter((member) => member.groupId === group.id && member.status === 'approved').length,
          pendingCount: state.groupMembers.filter((member) => member.groupId === group.id && member.status === 'pending').length,
        }
      }),
    groupLimitUsers,
  }
}

function assertKeepsAdmin(state: DemoState, member: GroupMember) {
  if (member.role !== 'admin' || member.status !== 'approved') return
  const others = state.groupMembers.some(
    (item) => item.id !== member.id && item.groupId === member.groupId && item.role === 'admin' && item.status === 'approved',
  )
  if (!others) throw new AppError('A group needs at least one admin. Promote someone else first.')
}
