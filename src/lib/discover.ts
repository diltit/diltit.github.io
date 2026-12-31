import type {
  DishEntry,
  FoodGroup,
  GroupMember,
  GroupRecommendation,
  PublicProfile,
  Recommendation,
  Restaurant,
  Snapshot,
} from '../types'
import { matchesCityState } from './format'

export type DiscoverScope = 'all' | 'friends' | 'groups' | string

export interface DiscoverEndorsement {
  id: string
  dishName: string
  kind: 'loved' | 'liked' | 'recommended'
  note: string
  person: PublicProfile
  groups: FoodGroup[]
  fromFriend: boolean
  /** Present for dish logs; recommendations leave this null. */
  rating: number | null
  mustOrderAgain: boolean
}

export interface DiscoverRestaurant {
  restaurant: Restaurant
  endorsements: DiscoverEndorsement[]
}

export function buildDiscoverFeed(
  snapshot: Snapshot,
  userId: string,
  friends: PublicProfile[],
  myGroups: FoodGroup[],
): DiscoverRestaurant[] {
  const friendIds = new Set(friends.map((friend) => friend.id))
  const groupById = new Map(myGroups.map((group) => [group.id, group]))
  const approvedMembers = snapshot.groupMembers.filter(
    (member) => member.status === 'approved' && groupById.has(member.groupId),
  )
  const groupsByMember = memberGroups(approvedMembers, groupById)
  const restaurants = new Map(snapshot.restaurants.map((restaurant) => [restaurant.id, restaurant]))
  const grouped = new Map<string, DiscoverRestaurant>()

  const add = (restaurantId: string, endorsement: DiscoverEndorsement) => {
    const restaurant = restaurants.get(restaurantId)
    if (!restaurant) return
    const current = grouped.get(restaurantId) ?? { restaurant, endorsements: [] }
    current.endorsements.push(endorsement)
    grouped.set(restaurantId, current)
  }

  for (const dish of snapshot.dishes) {
    if (dish.userId === userId) continue
    if (dish.verdict !== 'loved' && dish.verdict !== 'liked') continue
    if (!dish.author) continue
    const fromFriend = friendIds.has(dish.userId)
    const memberGroupsForUser = groupsByMember.get(dish.userId) ?? []
    if (!fromFriend && memberGroupsForUser.length === 0) continue

    add(dish.restaurantId, endorsementFromDish(dish, dish.author, memberGroupsForUser, fromFriend))
  }

  for (const rec of snapshot.recommendations) {
    if (rec.toUserId !== userId || !rec.fromUser || !friendIds.has(rec.fromUserId)) continue
    add(rec.restaurantId, endorsementFromFriendRec(rec, rec.fromUser))
  }

  for (const rec of snapshot.groupRecommendations) {
    const group = groupById.get(rec.groupId)
    if (!group || !rec.fromUser) continue
    add(rec.restaurantId, endorsementFromGroupRec(rec, rec.fromUser, group, friendIds.has(rec.fromUserId)))
  }

  return [...grouped.values()]
    .map((item) => ({
      ...item,
      endorsements: mergeEndorsements(item.endorsements).sort(compareEndorsements),
    }))
    .sort((a, b) => a.restaurant.name.localeCompare(b.restaurant.name))
}

export function filterDiscoverFeed(
  feed: DiscoverRestaurant[],
  scope: DiscoverScope,
  city: string,
  state: string,
): DiscoverRestaurant[] {
  return feed
    .map((item) => ({
      ...item,
      endorsements: item.endorsements.filter((endorsement) => matchesScope(endorsement, scope)),
    }))
    .filter((item) => item.endorsements.length > 0 && matchesCityState(item.restaurant, city, state))
}

export function discoverHasCityMatch(feed: DiscoverRestaurant[], city: string, state: string): boolean {
  if (!city.trim()) return true
  return feed.some((item) => matchesCityState(item.restaurant, city, state))
}

function memberGroups(members: GroupMember[], groups: Map<string, FoodGroup>): Map<string, FoodGroup[]> {
  const map = new Map<string, FoodGroup[]>()
  for (const member of members) {
    const group = groups.get(member.groupId)
    if (!group) continue
    const list = map.get(member.userId) ?? []
    list.push(group)
    map.set(member.userId, list)
  }
  return map
}

function endorsementFromDish(
  dish: DishEntry,
  person: PublicProfile,
  groups: FoodGroup[],
  fromFriend: boolean,
): DiscoverEndorsement {
  return {
    id: dish.id,
    dishName: dish.dishName,
    kind: dish.verdict === 'loved' ? 'loved' : 'liked',
    note: dish.notes,
    person,
    groups,
    fromFriend,
    rating: dish.rating,
    mustOrderAgain: dish.mustOrderAgain,
  }
}

function endorsementFromFriendRec(rec: Recommendation, person: PublicProfile): DiscoverEndorsement {
  return {
    id: `rec:${rec.id}`,
    dishName: rec.dishName,
    kind: 'recommended',
    note: rec.note,
    person,
    groups: [],
    fromFriend: true,
    rating: null,
    mustOrderAgain: false,
  }
}

function endorsementFromGroupRec(
  rec: GroupRecommendation,
  person: PublicProfile,
  group: FoodGroup,
  fromFriend: boolean,
): DiscoverEndorsement {
  return {
    id: `group-rec:${rec.id}`,
    dishName: rec.dishName,
    kind: 'recommended',
    note: rec.note,
    person,
    groups: [group],
    fromFriend,
    rating: null,
    mustOrderAgain: false,
  }
}

function matchesScope(endorsement: DiscoverEndorsement, scope: DiscoverScope): boolean {
  if (scope === 'all') return true
  if (scope === 'friends') return endorsement.fromFriend
  if (scope === 'groups') return endorsement.groups.length > 0
  return endorsement.groups.some((group) => group.id === scope)
}

function mergeEndorsements(items: DiscoverEndorsement[]): DiscoverEndorsement[] {
  const merged = new Map<string, DiscoverEndorsement>()
  for (const item of items) {
    const key = `${item.person.id}:${item.dishName.trim().toLowerCase()}`
    const current = merged.get(key)
    if (!current) {
      merged.set(key, { ...item, groups: [...item.groups] })
      continue
    }
    current.fromFriend = current.fromFriend || item.fromFriend
    current.kind = strongerKind(current.kind, item.kind)
    if (!current.note && item.note) current.note = item.note
    if ((item.rating ?? -1) > (current.rating ?? -1)) current.rating = item.rating
    current.mustOrderAgain = current.mustOrderAgain || item.mustOrderAgain
    for (const group of item.groups) {
      if (!current.groups.some((existing) => existing.id === group.id)) current.groups.push(group)
    }
  }
  return [...merged.values()]
}

function strongerKind(
  current: DiscoverEndorsement['kind'],
  next: DiscoverEndorsement['kind'],
): DiscoverEndorsement['kind'] {
  const rank = { loved: 0, recommended: 1, liked: 2 }
  return rank[next] < rank[current] ? next : current
}

function compareEndorsements(a: DiscoverEndorsement, b: DiscoverEndorsement): number {
  const rank = (kind: DiscoverEndorsement['kind']) => (kind === 'loved' ? 0 : kind === 'recommended' ? 1 : 2)
  return rank(a.kind) - rank(b.kind) || a.dishName.localeCompare(b.dishName) || a.person.displayName.localeCompare(b.person.displayName)
}

function endorsementScore(item: DiscoverEndorsement): number {
  const kindBoost = item.kind === 'loved' ? 20 : item.kind === 'recommended' ? 12 : 6
  const rating = item.rating ?? 0
  const must = item.mustOrderAgain ? 2 : 0
  return kindBoost + rating + must
}

/** Trip planning: destination city/state, highly rated friend/group dishes, grouped by restaurant. */
export function filterTripFeed(
  feed: DiscoverRestaurant[],
  scope: DiscoverScope,
  city: string,
  state: string,
): DiscoverRestaurant[] {
  if (!city.trim() && !state.trim()) return []

  return feed
    .map((item) => {
      const endorsements = item.endorsements
        .filter((endorsement) => matchesScope(endorsement, scope))
        .filter((endorsement) => endorsement.kind === 'loved' || (endorsement.rating != null && endorsement.rating >= 4))
        .sort((a, b) => endorsementScore(b) - endorsementScore(a) || a.dishName.localeCompare(b.dishName))
      return { ...item, endorsements }
    })
    .filter((item) => item.endorsements.length > 0 && matchesCityState(item.restaurant, city, state))
    .sort((a, b) => {
      const scoreA = Math.max(...a.endorsements.map(endorsementScore))
      const scoreB = Math.max(...b.endorsements.map(endorsementScore))
      return scoreB - scoreA || a.restaurant.name.localeCompare(b.restaurant.name)
    })
}
