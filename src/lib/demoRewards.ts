import type {
  AppNotification,
  DishEntry,
  DishSaveResult,
  ExplorerStanding,
  GroupMember,
  GroupRecommendation,
  RankId,
  RecMatch,
  Recommendation,
  Restaurant,
} from '../types'
import {
  clearRecommendationMatch,
  dishLogPoints,
  matchingRecommendations,
  monthlyExplorerBoard,
  noteQualifies,
  rankForPoints,
  recSendPoints,
  recTriedPoints,
  restaurantAddPoints,
  restaurantRecsForPrompt,
  utcDayKey,
  REWARD_RULES,
  type RecCandidate,
} from './rewards'

export interface DemoRewardUser {
  id: string
  displayName: string
  handle: string
  avatarColor: string
  avatarUrl: string | null
  points: number
  rank: RankId | null
}

export interface DemoRewardState {
  users: DemoRewardUser[]
  restaurants: Restaurant[]
  dishes: DishEntry[]
  recommendations: Recommendation[]
  groupRecommendations: GroupRecommendation[]
  groupMembers: GroupMember[]
  groups: { id: string; archivedAt: string | null }[]
  friendships: { requesterId: string; addresseeId: string; status: string }[]
  notifications: AppNotification[]
}

function candidatesFor(state: DemoRewardState, userId: string): RecCandidate[] {
  const approvedGroups = new Set(
    state.groupMembers.filter((member) => member.userId === userId && member.status === 'approved').map((member) => member.groupId),
  )
  const activeGroups = new Set(state.groups.filter((group) => !group.archivedAt).map((group) => group.id))
  const direct: RecCandidate[] = state.recommendations
    .filter((item) => item.toUserId === userId)
    .map((item) => ({
      id: item.id,
      kind: 'direct' as const,
      fromUserId: item.fromUserId,
      restaurantId: item.restaurantId,
      dishName: item.dishName,
      createdAt: item.createdAt,
    }))
  const group: RecCandidate[] = state.groupRecommendations
    .filter((item) => approvedGroups.has(item.groupId) && activeGroups.has(item.groupId))
    .map((item) => ({
      id: item.id,
      kind: 'group' as const,
      fromUserId: item.fromUserId,
      restaurantId: item.restaurantId,
      dishName: item.dishName,
      createdAt: item.createdAt,
    }))
  return [...direct, ...group]
}

function toMatch(candidate: RecCandidate): RecMatch {
  return {
    kind: candidate.kind,
    recommendationId: candidate.id,
    recommenderId: candidate.fromUserId,
    dishName: candidate.dishName,
    restaurantId: candidate.restaurantId,
    createdAt: candidate.createdAt,
  }
}

function addPoints(users: Map<string, DemoRewardUser>, userId: string, amount: number) {
  const user = users.get(userId)
  if (!user || amount === 0) return
  user.points = Math.max(0, user.points + amount)
  user.rank = rankForPoints(user.points)
}

function notify(
  state: DemoRewardState,
  userId: string,
  kind: AppNotification['kind'],
  title: string,
  actorId: string | null,
  payload: Record<string, unknown> = {},
) {
  state.notifications.unshift({
    id: crypto.randomUUID(),
    userId,
    kind,
    title,
    body: '',
    actorId,
    payload,
    readAt: null,
    createdAt: new Date().toISOString(),
  })
}

export function recomputeDemoRewards(state: DemoRewardState, options?: { notifyRankUps?: boolean; previousRanks?: Map<string, RankId | null> }) {
  const users = new Map(state.users.map((user) => [user.id, user]))
  for (const user of state.users) {
    user.points = 0
    user.rank = null
  }

  const restaurants = [...state.restaurants].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  const restaurantDay = new Map<string, number>()
  for (const restaurant of restaurants) {
    if (!restaurant.createdBy) continue
    const day = utcDayKey(restaurant.createdAt)
    const key = `${restaurant.createdBy}:${day}`
    const firstInDilt = !restaurants.some(
      (other) =>
        other.id !== restaurant.id &&
        other.createdAt < restaurant.createdAt &&
        other.name.trim().toLowerCase() === restaurant.name.trim().toLowerCase() &&
        other.city.trim().toLowerCase() === restaurant.city.trim().toLowerCase() &&
        other.state.trim().toLowerCase() === restaurant.state.trim().toLowerCase(),
    )
    const amount = restaurantAddPoints({
      notes: restaurant.notes,
      firstInDilt,
      restaurantPointsToday: restaurantDay.get(key) ?? 0,
    })
    restaurantDay.set(key, (restaurantDay.get(key) ?? 0) + amount)
    addPoints(users, restaurant.createdBy, amount)
  }

  const dishes = [...state.dishes].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  const dishDayPoints = new Map<string, number>()
  const dishDayCount = new Map<string, number>()
  for (const dish of dishes) {
    const day = utcDayKey(dish.createdAt)
    const key = `${dish.userId}:${day}`
    const amount = dishLogPoints({
      notes: dish.notes,
      dishesLoggedToday: dishDayCount.get(key) ?? 0,
      dishPointsToday: dishDayPoints.get(key) ?? 0,
    })
    dishDayCount.set(key, (dishDayCount.get(key) ?? 0) + 1)
    dishDayPoints.set(key, (dishDayPoints.get(key) ?? 0) + amount)
    addPoints(users, dish.userId, amount)

    if (!dish.recommenderId) {
      const match = clearRecommendationMatch(candidatesFor(state, dish.userId), {
        userId: dish.userId,
        restaurantId: dish.restaurantId,
        dishName: dish.dishName,
      })
      if (match) {
        dish.matchedRecommendationId = match.kind === 'direct' ? match.id : null
        dish.matchedGroupRecommendationId = match.kind === 'group' ? match.id : null
        dish.recommenderId = match.fromUserId
      }
    }

    if (dish.recommenderId) {
      const awards = recTriedPoints(dish.verdict)
      addPoints(users, dish.recommenderId, awards.recommender)
      addPoints(users, dish.userId, awards.friend)
    }
    if (dish.thankedAt && dish.recommenderId) {
      addPoints(users, dish.recommenderId, REWARD_RULES.thankYouRecommender)
      addPoints(users, dish.userId, REWARD_RULES.thankYouFriend)
    }
  }

  const recDay = new Map<string, number>()
  const recs = [
    ...state.recommendations.map((item) => ({ userId: item.fromUserId, dishEntryId: item.dishEntryId, createdAt: item.createdAt })),
    ...state.groupRecommendations.map((item) => ({ userId: item.fromUserId, dishEntryId: item.dishEntryId, createdAt: item.createdAt })),
  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  for (const rec of recs) {
    if (!rec.dishEntryId) continue
    const key = `${rec.userId}:${utcDayKey(rec.createdAt)}`
    const amount = recSendPoints(recDay.get(key) ?? 0)
    recDay.set(key, (recDay.get(key) ?? 0) + amount)
    addPoints(users, rec.userId, amount)
  }

  if (options?.notifyRankUps && options.previousRanks) {
    for (const user of state.users) {
      const previous = options.previousRanks.get(user.id)
      if (user.rank && previous !== user.rank && rankOrder(user.rank) > rankOrder(previous)) {
        notify(state, user.id, 'rank_up', `You reached ${user.rank}`, null, { rank: user.rank, points: user.points })
      }
    }
  }
}

function rankOrder(rank: RankId | null | undefined): number {
  if (!rank) return -1
  return ['Taster', 'Regular', 'Foodie', 'Connoisseur', 'Critic', 'DILT Legend'].indexOf(rank)
}

export function dishSaveResult(state: DemoRewardState, dish: DishEntry): DishSaveResult {
  const candidates = candidatesFor(state, dish.userId)
  const input = { userId: dish.userId, restaurantId: dish.restaurantId, dishName: dish.dishName }
  const match = dish.recommenderId
    ? matchingRecommendations(candidates, input)[0] ?? {
        id: dish.matchedRecommendationId ?? dish.matchedGroupRecommendationId ?? '',
        kind: dish.matchedGroupRecommendationId ? ('group' as const) : ('direct' as const),
        fromUserId: dish.recommenderId,
        restaurantId: dish.restaurantId,
        dishName: dish.dishName,
        createdAt: dish.createdAt,
      }
    : clearRecommendationMatch(candidates, input)
  return {
    id: dish.id,
    match: match ? toMatch(match) : null,
    nearbyRecs: match ? [] : restaurantRecsForPrompt(candidates, input).map(toMatch),
  }
}

export function demoMonthlyExplorers(state: DemoRewardState, userId: string): ExplorerStanding[] {
  const friendIds = state.friendships
    .filter((friendship) => friendship.status === 'accepted' && (friendship.requesterId === userId || friendship.addresseeId === userId))
    .map((friendship) => (friendship.requesterId === userId ? friendship.addresseeId : friendship.requesterId))
  const month = new Date().toISOString().slice(0, 7)
  const board = monthlyExplorerBoard({
    userId,
    friendIds,
    dishes: state.dishes,
    month,
  })
  const users = new Map(state.users.map((user) => [user.id, user]))
  return board
    .map((row) => {
      const user = users.get(row.userId)
      if (!user) return null
      return {
        userId: user.id,
        displayName: user.displayName,
        handle: user.handle,
        avatarColor: user.avatarColor,
        avatarUrl: user.avatarUrl,
        rank: user.rank,
        points: user.points,
        newSpots: row.newSpots,
      }
    })
    .filter((item): item is ExplorerStanding => item !== null)
}

export function seedDemoNotifications(state: DemoRewardState) {
  if (state.notifications.length > 0) return
  const eddie = state.users.find((user) => user.handle === 'eddie')
  const jordan = state.users.find((user) => user.handle === 'jordan')
  const maya = state.users.find((user) => user.handle === 'maya')
  if (!eddie) return
  const stamp = new Date().toISOString()
  if (jordan) {
    state.notifications.push({
      id: 'abababab-note-4aba-8aba-ababababab01',
      userId: eddie.id,
      kind: 'rec_tried',
      title: 'Jordan recommended the brown butter crab roll',
      body: 'Log it at Harbor & Rye if you try it.',
      actorId: jordan.id,
      payload: {},
      readAt: null,
      createdAt: stamp,
    })
  }
  if (maya) {
    state.notifications.push({
      id: 'abababab-note-4aba-8aba-ababababab02',
      userId: eddie.id,
      kind: 'rank_up',
      title: `You are a ${eddie.rank}`,
      body: `${eddie.points} points so far.`,
      actorId: null,
      payload: { rank: eddie.rank, points: eddie.points },
      readAt: stamp,
      createdAt: stamp,
    })
  }
}

export function noteBonusEligible(notes: string): boolean {
  return noteQualifies(notes, REWARD_RULES.dishNoteMinLength)
}
