import type { AppApi, DishEntry, FoodGroup, Friendship, GroupMember, GroupRecommendation, Profile, PublicProfile, Recommendation, Restaurant, Snapshot, WantToTry } from '../types'
import { colorFromHandle } from './constants'
import { AppError } from './errors'
import { sameDishName } from './format'
import { blobToDataUrl } from './avatarImage'
import { createSeed, type DemoState, type DemoUser } from './sampleData'
import { validateDish, validateGroup, validateGroupRecommendation, validateProfile, validateRecommendation, validateRestaurant, validateSignUp, validateWantToTry } from './validate'

export const DEMO_STORAGE_KEY = 'diltit.demo.v3'

function nowIso(): string {
  return new Date().toISOString()
}

function load(): DemoState {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY)
    if (!raw) return persist(createSeed())
    const parsed: unknown = JSON.parse(raw)
    if (!isState(parsed)) return persist(createSeed())
    return parsed
  } catch {
    return persist(createSeed())
  }
}

function persist(state: DemoState): DemoState {
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state))
  return state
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
    createdAt: user.createdAt,
  }
}

function toPublic(user: DemoUser): PublicProfile {
  return {
    id: user.id,
    displayName: user.displayName,
    handle: user.handle,
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl ?? null,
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
  const mine = new Set(
    state.groupMembers.filter((member) => member.userId === a && member.status === 'approved').map((member) => member.groupId),
  )
  return state.groupMembers.some((member) => member.userId === b && member.status === 'approved' && mine.has(member.groupId))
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
  if (member.userId === viewerId || member.status === 'approved') return true
  return isGroupAdmin(state, member.groupId, viewerId)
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

  const groups = state.groups
    .map((group) => ({
      ...group,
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
  return { restaurants, dishes, friendships, recommendations, wantToTry, groups, groupMembers, groupRecommendations }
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
      createdAt: nowIso(),
    }
    state.users.push(user)
    persist(state)
    return { profile: null, needsConfirmation: true }
  },

  async signOut() {
    const state = load()
    state.sessionUserId = null
    persist(state)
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
    return buildSnapshot(state, user.id)
  },

  async saveRestaurant(input, id) {
    const clean = validateRestaurant(input)
    const state = load()
    const user = requireUser(state)
    const duplicate = state.restaurants.find(
      (restaurant) => restaurant.name.trim().toLowerCase() === clean.name.toLowerCase() && restaurant.id !== id,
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
      existing.updatedAt = stamp
      persist(state)
      return { ...existing }
    }
    const restaurant: Restaurant = {
      id: crypto.randomUUID(),
      createdBy: user.id,
      ...clean,
      neighborhood: '',
      latitude: null,
      longitude: null,
      createdAt: stamp,
      updatedAt: stamp,
    }
    state.restaurants.push(restaurant)
    persist(state)
    return restaurant
  },

  async deleteRestaurant(id) {
    const state = load()
    const user = requireUser(state)
    const existing = state.restaurants.find((restaurant) => restaurant.id === id)
    if (!existing) return
    if (existing.createdBy !== user.id) throw new AppError('You can only delete a restaurant you added.')
    state.restaurants = state.restaurants.filter((restaurant) => restaurant.id !== id)
    state.dishes = state.dishes.filter((dish) => dish.restaurantId !== id)
    state.recommendations = state.recommendations.filter((recommendation) => recommendation.restaurantId !== id)
    state.wantToTry = state.wantToTry.filter((item) => item.restaurantId !== id)
    state.groupRecommendations = state.groupRecommendations.filter((item) => item.restaurantId !== id)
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
      persist(state)
      return
    }
    const dish: DishEntry = {
      id: crypto.randomUUID(),
      userId: user.id,
      ...clean,
      createdAt: stamp,
      updatedAt: stamp,
    }
    state.dishes.push(dish)
    persist(state)
  },

  async deleteDish(id) {
    const state = load()
    const user = requireUser(state)
    const existing = state.dishes.find((dish) => dish.id === id)
    if (!existing) return
    if (existing.userId !== user.id) throw new AppError('You can only delete a dish you logged.')
    state.dishes = state.dishes.filter((dish) => dish.id !== id)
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

  async acceptFriendRequest(id) {
    const state = load()
    const user = requireUser(state)
    const friendship = state.friendships.find((item) => item.id === id)
    if (!friendship || friendship.addresseeId !== user.id || friendship.status !== 'pending') {
      throw new AppError('That request isn’t waiting on you.')
    }
    friendship.status = 'accepted'
    friendship.updatedAt = nowIso()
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
      if (!dish || !canSeeDish(state, user.id, dish.userId)) throw new AppError('That dish is not available to recommend.')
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
    const stamp = nowIso()
    const group: FoodGroup = {
      id: crypto.randomUUID(),
      createdBy: user.id,
      ...clean,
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
    if (!state.groups.some((group) => group.id === groupId)) throw new AppError('That group is gone.')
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
      if (!dish || !canSeeDish(state, user.id, dish.userId)) throw new AppError('That dish is not available to recommend.')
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
    persist(state)
  },

  async resetDemo() {
    persist(createSeed())
  },
} satisfies AppApi

function assertKeepsAdmin(state: DemoState, member: GroupMember) {
  if (member.role !== 'admin' || member.status !== 'approved') return
  const others = state.groupMembers.some(
    (item) => item.id !== member.id && item.groupId === member.groupId && item.role === 'admin' && item.status === 'approved',
  )
  if (!others) throw new AppError('A group needs at least one admin. Promote someone else first.')
}
