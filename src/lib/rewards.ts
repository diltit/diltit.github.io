import type { RankId, Verdict } from '../types'
import { sameDishName } from './format'

/**
 * Live point values live in `private.reward_settings` (migration 009).
 * Demo Mode and these tests use the same numbers. If Eddie tweaks SQL, update this file too.
 */
export const REWARD_RULES = {
  dishLog: 8,
  dishNoteBonus: 4,
  dishNoteMinLength: 20,
  restaurantAdd: 6,
  restaurantFirstBonus: 10,
  restaurantNoteBonus: 2,
  restaurantNoteMinLength: 20,
  recSend: 2,
  recTriedLovedRecommender: 35,
  recTriedLikedRecommender: 20,
  recTriedSkipRecommender: 5,
  recTriedLovedFriend: 15,
  recTriedLikedFriend: 8,
  recTriedSkipFriend: 3,
  thankYouRecommender: 3,
  thankYouFriend: 1,
  dailyDishCap: 40,
  dailyRestaurantCap: 18,
  dailyRecSendCap: 10,
  dishDiminishingAfter: 3,
} as const

export const RANKS: { id: RankId; minPoints: number }[] = [
  { id: 'Taster', minPoints: 40 },
  { id: 'Regular', minPoints: 120 },
  { id: 'Foodie', minPoints: 280 },
  { id: 'Connoisseur', minPoints: 500 },
  { id: 'Critic', minPoints: 750 },
  { id: 'DILT Legend', minPoints: 1000 },
]

export function rankForPoints(points: number): RankId | null {
  const safe = Math.max(0, Math.floor(points))
  let current: RankId | null = null
  for (const rank of RANKS) {
    if (safe >= rank.minPoints) current = rank.id
  }
  return current
}

export function nextRank(points: number): { id: RankId; minPoints: number } | null {
  const safe = Math.max(0, Math.floor(points))
  return RANKS.find((rank) => rank.minPoints > safe) ?? null
}

export function rankProgress(points: number): {
  rank: RankId | null
  points: number
  nextRank: RankId | null
  nextAt: number | null
  remaining: number
  ratio: number
} {
  const safe = Math.max(0, Math.floor(points))
  const rank = rankForPoints(safe)
  const upcoming = nextRank(safe)
  const currentMin = rank ? (RANKS.find((item) => item.id === rank)?.minPoints ?? 0) : 0
  if (!upcoming) {
    return { rank, points: safe, nextRank: null, nextAt: null, remaining: 0, ratio: 1 }
  }
  const span = upcoming.minPoints - currentMin
  const gained = safe - currentMin
  return {
    rank,
    points: safe,
    nextRank: upcoming.id,
    nextAt: upcoming.minPoints,
    remaining: upcoming.minPoints - safe,
    ratio: span <= 0 ? 1 : Math.min(1, Math.max(0, gained / span)),
  }
}

export function noteQualifies(notes: string, minLength: number): boolean {
  return notes.trim().length >= minLength
}

export function dishLogPoints(input: {
  notes: string
  dishesLoggedToday: number
  dishPointsToday: number
}): number {
  let amount: number = REWARD_RULES.dishLog
  if (noteQualifies(input.notes, REWARD_RULES.dishNoteMinLength)) amount += REWARD_RULES.dishNoteBonus
  if (input.dishesLoggedToday >= REWARD_RULES.dishDiminishingAfter) amount = Math.floor(amount / 2)
  const remaining = Math.max(0, REWARD_RULES.dailyDishCap - input.dishPointsToday)
  return Math.min(amount, remaining)
}

export function restaurantAddPoints(input: {
  notes: string
  firstInDilt: boolean
  restaurantPointsToday: number
}): number {
  let amount: number = REWARD_RULES.restaurantAdd
  if (input.firstInDilt) amount += REWARD_RULES.restaurantFirstBonus
  if (noteQualifies(input.notes, REWARD_RULES.restaurantNoteMinLength)) amount += REWARD_RULES.restaurantNoteBonus
  const remaining = Math.max(0, REWARD_RULES.dailyRestaurantCap - input.restaurantPointsToday)
  return Math.min(amount, remaining)
}

export function recSendPoints(recSendPointsToday: number): number {
  const remaining = Math.max(0, REWARD_RULES.dailyRecSendCap - recSendPointsToday)
  return Math.min(REWARD_RULES.recSend, remaining)
}

export function recTriedPoints(verdict: Verdict): { recommender: number; friend: number } {
  if (verdict === 'loved') {
    return { recommender: REWARD_RULES.recTriedLovedRecommender, friend: REWARD_RULES.recTriedLovedFriend }
  }
  if (verdict === 'liked') {
    return { recommender: REWARD_RULES.recTriedLikedRecommender, friend: REWARD_RULES.recTriedLikedFriend }
  }
  return { recommender: REWARD_RULES.recTriedSkipRecommender, friend: REWARD_RULES.recTriedSkipFriend }
}

export function normalizeDishKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

export interface RecCandidate {
  id: string
  kind: 'direct' | 'group'
  fromUserId: string
  restaurantId: string
  dishName: string
  createdAt: string
}

export function matchingRecommendations(
  candidates: RecCandidate[],
  input: { userId: string; restaurantId: string; dishName: string },
): RecCandidate[] {
  return candidates
    .filter(
      (item) =>
        item.fromUserId !== input.userId &&
        item.restaurantId === input.restaurantId &&
        sameDishName(item.dishName, input.dishName),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
}

export function clearRecommendationMatch(
  candidates: RecCandidate[],
  input: { userId: string; restaurantId: string; dishName: string },
): RecCandidate | null {
  const matches = matchingRecommendations(candidates, input)
  return matches[0] ?? null
}

export function restaurantRecsForPrompt(
  candidates: RecCandidate[],
  input: { userId: string; restaurantId: string; dishName: string },
): RecCandidate[] {
  const exact = new Set(matchingRecommendations(candidates, input).map((item) => item.id))
  return candidates
    .filter(
      (item) =>
        item.fromUserId !== input.userId &&
        item.restaurantId === input.restaurantId &&
        !exact.has(item.id),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
}

export function utcDayKey(iso: string): string {
  return iso.slice(0, 10)
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7)
}

export interface ExplorerRow {
  userId: string
  newSpots: number
}

export function monthlyExplorerBoard(input: {
  userId: string
  friendIds: string[]
  dishes: { userId: string; restaurantId: string; createdAt: string }[]
  month: string
}): ExplorerRow[] {
  const allowed = new Set([input.userId, ...input.friendIds])
  const firstLog = new Map<string, string>()
  for (const dish of input.dishes) {
    if (!allowed.has(dish.userId)) continue
    const key = `${dish.userId}:${dish.restaurantId}`
    const current = firstLog.get(key)
    if (!current || dish.createdAt < current) firstLog.set(key, dish.createdAt)
  }
  const counts = new Map<string, number>()
  for (const id of allowed) counts.set(id, 0)
  for (const [key, createdAt] of firstLog) {
    if (monthKey(createdAt) !== input.month) continue
    const userId = key.slice(0, key.indexOf(':'))
    counts.set(userId, (counts.get(userId) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([userId, newSpots]) => ({ userId, newSpots }))
    .sort((a, b) => b.newSpots - a.newSpots || a.userId.localeCompare(b.userId))
}
