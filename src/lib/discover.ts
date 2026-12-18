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
  group: FoodGroup | null
  fromFriend: boolean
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

    if (fromFriend) {
      add(dish.restaurantId, endorsementFromDish(dish, dish.author, null, true))
    }
    for (const group of memberGroupsForUser) {
      add(dish.restaurantId, endorsementFromDish(dish, dish.author, group, fromFriend))
    }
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
      endorsements: dedupeEndorsements(item.endorsements).sort(compareEndorsements),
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
  group: FoodGroup | null,
  fromFriend: boolean,
): DiscoverEndorsement {
  return {
    id: `${dish.id}:${group?.id ?? 'friend'}`,
    dishName: dish.dishName,
    kind: dish.verdict === 'loved' ? 'loved' : 'liked',
    note: dish.notes,
    person,
    group,
    fromFriend,
  }
}

function endorsementFromFriendRec(rec: Recommendation, person: PublicProfile): DiscoverEndorsement {
  return {
    id: `rec:${rec.id}`,
    dishName: rec.dishName,
    kind: 'recommended',
    note: rec.note,
    person,
    group: null,
    fromFriend: true,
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
    group,
    fromFriend,
  }
}

function matchesScope(endorsement: DiscoverEndorsement, scope: DiscoverScope): boolean {
  if (scope === 'all') return true
  if (scope === 'friends') return endorsement.fromFriend && !endorsement.group
  if (scope === 'groups') return Boolean(endorsement.group)
  return endorsement.group?.id === scope
}

function dedupeEndorsements(items: DiscoverEndorsement[]): DiscoverEndorsement[] {
  const seen = new Set<string>()
  const result: DiscoverEndorsement[] = []
  for (const item of items) {
    const key = `${item.person.id}:${item.dishName.trim().toLowerCase()}:${item.kind}:${item.group?.id ?? 'friend'}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(item)
  }
  return result
}

function compareEndorsements(a: DiscoverEndorsement, b: DiscoverEndorsement): number {
  const rank = (kind: DiscoverEndorsement['kind']) => (kind === 'loved' ? 0 : kind === 'recommended' ? 1 : 2)
  return rank(a.kind) - rank(b.kind) || a.dishName.localeCompare(b.dishName) || a.person.displayName.localeCompare(b.person.displayName)
}
