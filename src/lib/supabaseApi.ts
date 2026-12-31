import type {
  AdminDashboard,
  AdminGroupAction,
  AppApi,
  AppNotification,
  DishEntry,
  DishSaveResult,
  ExplorerStanding,
  NotificationKind,
  RankId,
  RecMatch,
  FoodGroup,
  Friendship,
  GroupMember,
  GroupRecommendation,
  FriendSuggestion,
  InviteAcceptResult,
  InviteAcceptStatus,
  Profile,
  PublicProfile,
  Recommendation,
  Restaurant,
  Snapshot,
  WantToTry,
} from '../types'
import { colorFromHandle } from './constants'
import { AppError, friendlyError } from './errors'
import { normalizeHandle } from './format'
import { requireClient } from './supabaseClient'
import { invitePath, normalizeInviteToken, readPendingInvite } from './invites'
import { escapeIlike, sameRestaurantPlace } from './restaurants'
import { clearRecommendationMatch, matchingRecommendations, restaurantRecsForPrompt, type RecCandidate } from './rewards'
import { validateDish, validateEmail, validateGroup, validateGroupRecommendation, validatePassword, validateProfile, validateRecommendation, validateRestaurant, validateSignUp, validateWantToTry } from './validate'
import type { AuthChange, SnapshotPart } from '../types'

interface ProfileRow {
  id: string
  display_name: string
  handle: string
  avatar_color: string
  avatar_url?: string | null
  is_admin?: boolean | null
  created_at?: string
  rank?: string | null
  points?: number | null
}

interface RestaurantRow {
  id: string
  created_by: string | null
  name: string
  cuisine: string
  city: string
  state: string
  neighborhood: string
  notes: string
  latitude?: number | null
  longitude?: number | null
  created_at: string
  updated_at: string
  creator?: ProfileRow | ProfileRow[] | null
}

interface DishRow {
  id: string
  user_id: string
  restaurant_id: string
  dish_name: string
  category: DishEntry['category']
  verdict: DishEntry['verdict']
  rating: number | null
  must_order_again: boolean
  notes: string
  tried_at: string
  created_at: string
  updated_at: string
  matched_recommendation_id?: string | null
  matched_group_recommendation_id?: string | null
  recommender_id?: string | null
  thanked_at?: string | null
  author?: ProfileRow | ProfileRow[] | null
  restaurant?: RestaurantRow | RestaurantRow[] | null
  recommender?: ProfileRow | ProfileRow[] | null
}

interface FriendshipRow {
  id: string
  requester_id: string
  addressee_id: string
  status: Friendship['status']
  created_at: string
  updated_at: string
  requester?: ProfileRow | ProfileRow[] | null
  addressee?: ProfileRow | ProfileRow[] | null
}

interface RecommendationRow {
  id: string
  from_user_id: string
  to_user_id: string
  restaurant_id: string
  dish_name: string
  note: string
  dish_entry_id: string | null
  created_at: string
  from_user?: ProfileRow | ProfileRow[] | null
  to_user?: ProfileRow | ProfileRow[] | null
  restaurant?: BriefRestaurantRow | BriefRestaurantRow[] | null
}

interface WantRow {
  id: string
  user_id: string
  restaurant_id: string
  dish_name: string
  note: string
  recommendation_id: string | null
  created_at: string
  restaurant?: BriefRestaurantRow | BriefRestaurantRow[] | null
}

interface GroupRow {
  id: string
  created_by: string | null
  name: string
  description: string
  city: string
  state: string
  archived_at?: string | null
  created_at: string
  updated_at: string
  creator?: ProfileRow | ProfileRow[] | null
}

interface GroupMemberRow {
  id: string
  group_id: string
  user_id: string
  role: GroupMember['role']
  status: GroupMember['status']
  created_at: string
  updated_at: string
  profile?: ProfileRow | ProfileRow[] | null
}

interface GroupRecommendationRow {
  id: string
  group_id: string
  from_user_id: string
  restaurant_id: string
  dish_name: string
  note: string
  dish_entry_id: string | null
  created_at: string
  from_user?: ProfileRow | ProfileRow[] | null
  restaurant?: BriefRestaurantRow | BriefRestaurantRow[] | null
}

type BriefRestaurantRow = Pick<RestaurantRow, 'id' | 'name' | 'cuisine' | 'city' | 'state' | 'neighborhood'>

const profileEmbed = 'id, display_name, handle, avatar_color, avatar_url, rank, points'
const restaurantColumns = 'id, created_by, name, cuisine, city, state, neighborhood, notes, latitude, longitude, created_at, updated_at'
const profileColumns = 'id, display_name, handle, avatar_color, avatar_url, created_at, rank, points'
const groupColumns = 'id, created_by, name, description, city, state, archived_at, created_at, updated_at'
const briefRestaurantColumns = 'id, name, cuisine, city, state, neighborhood'

const RANKS: RankId[] = ['Taster', 'Regular', 'Foodie', 'Connoisseur', 'Critic', 'DILT Legend']

function asRank(value: string | null | undefined): RankId | null {
  return RANKS.includes(value as RankId) ? (value as RankId) : null
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function mapPublic(row: ProfileRow | null): PublicProfile | undefined {
  if (!row) return undefined
  return {
    id: row.id,
    displayName: row.display_name,
    handle: row.handle,
    avatarColor: row.avatar_color,
    avatarUrl: row.avatar_url ?? null,
    rank: asRank(row.rank),
    points: typeof row.points === 'number' ? row.points : 0,
  }
}

function mapProfile(row: ProfileRow, email?: string): Profile {
  return {
    id: row.id,
    email,
    displayName: row.display_name,
    handle: row.handle,
    avatarColor: row.avatar_color,
    avatarUrl: row.avatar_url ?? null,
    isAdmin: Boolean(row.is_admin),
    createdAt: row.created_at ?? new Date().toISOString(),
    rank: asRank(row.rank),
    points: typeof row.points === 'number' ? row.points : 0,
  }
}

function mapRestaurant(row: RestaurantRow): Restaurant {
  return {
    id: row.id,
    createdBy: row.created_by,
    name: row.name,
    cuisine: row.cuisine,
    city: row.city ?? '',
    state: row.state ?? '',
    neighborhood: row.neighborhood ?? '',
    notes: row.notes,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    creator: mapPublic(one(row.creator)),
  }
}

function briefRestaurant(row: BriefRestaurantRow | null): Recommendation['restaurant'] {
  if (!row) return undefined
  return {
    id: row.id,
    name: row.name,
    cuisine: row.cuisine,
    city: row.city ?? '',
    state: row.state ?? '',
    neighborhood: row.neighborhood ?? '',
  }
}

function mapGroup(row: GroupRow): FoodGroup {
  return {
    id: row.id,
    createdBy: row.created_by,
    name: row.name,
    description: row.description ?? '',
    city: row.city ?? '',
    state: row.state ?? '',
    archivedAt: row.archived_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    creator: mapPublic(one(row.creator)),
  }
}

function mapGroupMember(row: GroupMemberRow): GroupMember {
  return {
    id: row.id,
    groupId: row.group_id,
    userId: row.user_id,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    profile: mapPublic(one(row.profile)),
  }
}

function mapGroupRecommendation(row: GroupRecommendationRow): GroupRecommendation {
  return {
    id: row.id,
    groupId: row.group_id,
    fromUserId: row.from_user_id,
    restaurantId: row.restaurant_id,
    dishName: row.dish_name,
    note: row.note ?? '',
    dishEntryId: row.dish_entry_id,
    createdAt: row.created_at,
    fromUser: mapPublic(one(row.from_user)),
    restaurant: briefRestaurant(one(row.restaurant)),
  }
}

function mapDish(row: DishRow): DishEntry {
  const restaurant = one(row.restaurant)
  return {
    id: row.id,
    userId: row.user_id,
    restaurantId: row.restaurant_id,
    dishName: row.dish_name,
    category: row.category,
    verdict: row.verdict,
    rating: row.rating,
    mustOrderAgain: row.must_order_again,
    notes: row.notes ?? '',
    triedAt: row.tried_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    matchedRecommendationId: row.matched_recommendation_id ?? null,
    matchedGroupRecommendationId: row.matched_group_recommendation_id ?? null,
    recommenderId: row.recommender_id ?? null,
    thankedAt: row.thanked_at ?? null,
    author: mapPublic(one(row.author)),
    restaurant: restaurant ? mapRestaurant(restaurant) : undefined,
    recommender: mapPublic(one(row.recommender)),
  }
}

function mapFriendship(row: FriendshipRow): Friendship {
  return {
    id: row.id,
    requesterId: row.requester_id,
    addresseeId: row.addressee_id,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    requester: mapPublic(one(row.requester)),
    addressee: mapPublic(one(row.addressee)),
  }
}

function mapRecommendation(row: RecommendationRow): Recommendation {
  return {
    id: row.id,
    fromUserId: row.from_user_id,
    toUserId: row.to_user_id,
    restaurantId: row.restaurant_id,
    dishName: row.dish_name,
    note: row.note ?? '',
    dishEntryId: row.dish_entry_id,
    createdAt: row.created_at,
    fromUser: mapPublic(one(row.from_user)),
    toUser: mapPublic(one(row.to_user)),
    restaurant: briefRestaurant(one(row.restaurant)),
  }
}

function mapWant(row: WantRow): WantToTry {
  return {
    id: row.id,
    userId: row.user_id,
    restaurantId: row.restaurant_id,
    dishName: row.dish_name,
    note: row.note ?? '',
    recommendationId: row.recommendation_id,
    createdAt: row.created_at,
    restaurant: briefRestaurant(one(row.restaurant)),
  }
}

function raise(error: { message?: string; code?: string } | null): void {
  if (error) throw new AppError(friendlyError(error))
}

const SNAPSHOT_PAGE_SIZE = 1000

async function fetchAllRows<T>(
  run: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message?: string; code?: string } | null }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += SNAPSHOT_PAGE_SIZE) {
    const { data, error } = await run(from, from + SNAPSHOT_PAGE_SIZE - 1)
    raise(error)
    const page = data ?? []
    rows.push(...page)
    if (page.length < SNAPSHOT_PAGE_SIZE) break
  }
  return rows
}

async function currentUser(): Promise<{ id: string; email?: string }> {
  const client = requireClient()
  const { data, error } = await client.auth.getUser()
  if (error) throw new AppError(friendlyError(error))
  const user = data.user
  if (!user) throw new AppError('Please sign in again.')
  return { id: user.id, email: user.email }
}

async function fetchProfile(userId: string, email?: string): Promise<Profile> {
  const client = requireClient()
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data, error } = await client
      .from('profiles')
      .select(profileColumns)
      .eq('id', userId)
      .maybeSingle()
    if (error) throw new AppError(friendlyError(error))
    if (data) return mapOwnProfile(data as ProfileRow, email)
    await new Promise((resolve) => window.setTimeout(resolve, 250))
  }
  throw new AppError('You’re signed in, but your profile isn’t in the database yet. Run supabase/schema.sql in the Supabase SQL editor, then try again.')
}

async function assertOwnDish(dishEntryId: string | null, userId: string): Promise<void> {
  if (!dishEntryId) return
  const client = requireClient()
  const { data, error } = await client.from('dish_entries').select('id, user_id').eq('id', dishEntryId).maybeSingle()
  if (error) throw new AppError(friendlyError(error))
  if (!data || data.user_id !== userId) throw new AppError('You can only attach a dish you logged.')
}

function wants(parts: SnapshotPart[] | undefined, part: SnapshotPart): boolean {
  return !parts || parts.includes(part)
}

async function mapOwnProfile(row: ProfileRow, email?: string): Promise<Profile> {
  const client = requireClient()
  const admin = await client.rpc('is_admin')
  if (admin.error) throw new AppError(friendlyError(admin.error))
  return mapProfile({ ...row, is_admin: Boolean(admin.data) }, email)
}

export const supabaseApi = {
  async getSession() {
    const client = requireClient()
    const { data, error } = await client.auth.getUser()
    if (error) throw new AppError(friendlyError(error))
    const user = data.user
    if (!user) return null
    return fetchProfile(user.id, user.email)
  },

  async signIn(email, password) {
    const client = requireClient()
    const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password })
    if (error) throw new AppError(friendlyError(error))
    if (!data.user) throw new AppError('That email and password didn’t match.')
    return fetchProfile(data.user.id, data.user.email)
  },

  async signUp(input) {
    const clean = validateSignUp(input)
    const client = requireClient()
    const existing = await client.rpc('handle_taken', { p_handle: clean.handle })
    if (existing.error) throw new AppError(friendlyError(existing.error))
    if (existing.data) throw new AppError('That @handle is already taken.')

    const pendingInvite = readPendingInvite()
    const { data, error } = await client.auth.signUp({
      email: clean.email,
      password: input.password,
      options: {
        emailRedirectTo: pendingInvite ? `${window.location.origin}${invitePath(pendingInvite)}` : undefined,
        data: {
          display_name: clean.displayName,
          handle: clean.handle,
          avatar_color: colorFromHandle(clean.handle),
        },
      },
    })
    if (error) throw new AppError(friendlyError(error))
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new AppError('An account with that email already exists. Try signing in.')
    }
    if (!data.session || !data.user) return { profile: null, needsConfirmation: true }
    const profile = await fetchProfile(data.user.id, data.user.email ?? clean.email)
    return { profile, needsConfirmation: false }
  },

  async signOut() {
    const client = requireClient()
    const { error } = await client.auth.signOut()
    if (error) throw new AppError(friendlyError(error))
  },

  async requestPasswordReset(email) {
    const clean = validateEmail(email)
    const client = requireClient()
    const redirectTo = `${window.location.origin}/reset-password`
    const { error } = await client.auth.resetPasswordForEmail(clean, { redirectTo })
    if (error) throw new AppError(friendlyError(error))
  },

  async updatePassword(password) {
    const clean = validatePassword(password)
    const client = requireClient()
    const { data, error } = await client.auth.updateUser({ password: clean })
    if (error) throw new AppError(friendlyError(error))
    if (!data.user) throw new AppError('Please sign in again.')
    return fetchProfile(data.user.id, data.user.email)
  },

  subscribeAuth(listener) {
    const client = requireClient()
    const { data } = client.auth.onAuthStateChange((event, session) => {
      const mapped: AuthChange['event'] | null =
        event === 'SIGNED_IN'
          ? 'signed_in'
          : event === 'SIGNED_OUT'
            ? 'signed_out'
            : event === 'PASSWORD_RECOVERY'
              ? 'password_recovery'
              : event === 'TOKEN_REFRESHED'
                ? 'token_refreshed'
                : event === 'USER_UPDATED'
                  ? 'user_updated'
                  : null
      if (!mapped) return
      listener({ event: mapped, userId: session?.user.id ?? null })
    })
    return () => data.subscription.unsubscribe()
  },

  async updateProfile(input) {
    const clean = validateProfile(input)
    const client = requireClient()
    const me = await currentUser()
    const { data, error } = await client
      .from('profiles')
      .update({
        display_name: clean.displayName,
        handle: clean.handle,
        avatar_color: clean.avatarColor,
      })
      .eq('id', me.id)
      .select(profileColumns)
      .maybeSingle()
    if (error) throw new AppError(friendlyError(error))
    if (!data) throw new AppError('Your profile could not be updated.')
    return mapOwnProfile(data as ProfileRow, me.email)
  },

  async uploadAvatar(image) {
    const client = requireClient()
    const me = await currentUser()
    const type = image.type === 'image/webp' ? 'image/webp' : 'image/jpeg'
    const extension = type === 'image/webp' ? 'webp' : 'jpg'
    const path = `${me.id}/avatar.${extension}`
    const existing = await client.storage.from('avatars').list(me.id)
    if (existing.error) throw new AppError(friendlyError(existing.error))
    const stale = (existing.data ?? [])
      .map((item) => `${me.id}/${item.name}`)
      .filter((item) => item !== path)
    if (stale.length > 0) {
      const removed = await client.storage.from('avatars').remove(stale)
      if (removed.error) throw new AppError(friendlyError(removed.error))
    }
    const uploaded = await client.storage.from('avatars').upload(path, image, {
      upsert: true,
      contentType: type,
      cacheControl: '3600',
    })
    if (uploaded.error) throw new AppError(friendlyError(uploaded.error))
    const publicUrl = client.storage.from('avatars').getPublicUrl(path).data.publicUrl
    const avatarUrl = `${publicUrl}?v=${Date.now()}`
    const { data, error } = await client
      .from('profiles')
      .update({ avatar_url: avatarUrl })
      .eq('id', me.id)
      .select(profileColumns)
      .maybeSingle()
    if (error) throw new AppError(friendlyError(error))
    if (!data) throw new AppError('Your photo uploaded, but the profile could not be updated.')
    return mapOwnProfile(data as ProfileRow, me.email)
  },

  async removeAvatar() {
    const client = requireClient()
    const me = await currentUser()
    const existing = await client.storage.from('avatars').list(me.id)
    if (existing.error) throw new AppError(friendlyError(existing.error))
    const paths = (existing.data ?? []).map((item) => `${me.id}/${item.name}`)
    if (paths.length > 0) {
      const removed = await client.storage.from('avatars').remove(paths)
      if (removed.error) throw new AppError(friendlyError(removed.error))
    }
    const { data, error } = await client
      .from('profiles')
      .update({ avatar_url: null })
      .eq('id', me.id)
      .select(profileColumns)
      .maybeSingle()
    if (error) throw new AppError(friendlyError(error))
    if (!data) throw new AppError('Your photo could not be removed.')
    return mapOwnProfile(data as ProfileRow, me.email)
  },

  async loadSnapshot(parts) {
    const client = requireClient()
    await currentUser()
    const [restaurants, dishes, friendships, recommendations, wantToTry, groups, groupMembers, groupRecommendations, notifications] =
      await Promise.all([
        wants(parts, 'restaurants')
          ? fetchAllRows<RestaurantRow>((from, to) =>
              client
                .from('restaurants')
                .select(`${restaurantColumns}, creator:profiles!restaurants_created_by_fkey (${profileEmbed})`)
                .order('updated_at', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to),
            )
          : Promise.resolve([] as RestaurantRow[]),
        wants(parts, 'dishes')
          ? fetchAllRows<DishRow>((from, to) =>
              client
                .from('dish_entries')
                .select(`
          id, user_id, restaurant_id, dish_name, category, verdict, rating, must_order_again, notes, tried_at, created_at, updated_at,
          matched_recommendation_id, matched_group_recommendation_id, recommender_id, thanked_at,
          author:profiles!dish_entries_user_id_fkey (${profileEmbed}),
          recommender:profiles!dish_entries_recommender_id_fkey (${profileEmbed}),
          restaurant:restaurants!dish_entries_restaurant_id_fkey (${restaurantColumns})
        `)
                .order('tried_at', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to),
            )
          : Promise.resolve([] as DishRow[]),
        wants(parts, 'friendships')
          ? fetchAllRows<FriendshipRow>((from, to) =>
              client
                .from('friendships')
                .select(`
          id, requester_id, addressee_id, status, created_at, updated_at,
          requester:profiles!friendships_requester_id_fkey (${profileEmbed}),
          addressee:profiles!friendships_addressee_id_fkey (${profileEmbed})
        `)
                .order('created_at', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to),
            )
          : Promise.resolve([] as FriendshipRow[]),
        wants(parts, 'recommendations')
          ? fetchAllRows<RecommendationRow>((from, to) =>
              client
                .from('recommendations')
                .select(`
          id, from_user_id, to_user_id, restaurant_id, dish_name, note, dish_entry_id, created_at,
          from_user:profiles!recommendations_from_user_id_fkey (${profileEmbed}),
          to_user:profiles!recommendations_to_user_id_fkey (${profileEmbed}),
          restaurant:restaurants!recommendations_restaurant_id_fkey (${briefRestaurantColumns})
        `)
                .order('created_at', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to),
            )
          : Promise.resolve([] as RecommendationRow[]),
        wants(parts, 'wantToTry')
          ? fetchAllRows<WantRow>((from, to) =>
              client
                .from('want_to_try')
                .select(`
          id, user_id, restaurant_id, dish_name, note, recommendation_id, created_at,
          restaurant:restaurants!want_to_try_restaurant_id_fkey (${briefRestaurantColumns})
        `)
                .order('created_at', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to),
            )
          : Promise.resolve([] as WantRow[]),
        wants(parts, 'groups')
          ? fetchAllRows<GroupRow>((from, to) =>
              client
                .from('groups')
                .select(`${groupColumns}, creator:profiles!groups_created_by_fkey (${profileEmbed})`)
                .order('name', { ascending: true })
                .order('id', { ascending: true })
                .range(from, to),
            )
          : Promise.resolve([] as GroupRow[]),
        wants(parts, 'groupMembers')
          ? fetchAllRows<GroupMemberRow>((from, to) =>
              client
                .from('group_members')
                .select(`id, group_id, user_id, role, status, created_at, updated_at, profile:profiles!group_members_user_id_fkey (${profileEmbed})`)
                .order('id', { ascending: true })
                .range(from, to),
            )
          : Promise.resolve([] as GroupMemberRow[]),
        wants(parts, 'groupRecommendations')
          ? fetchAllRows<GroupRecommendationRow>((from, to) =>
              client
                .from('group_recommendations')
                .select(`
          id, group_id, from_user_id, restaurant_id, dish_name, note, dish_entry_id, created_at,
          from_user:profiles!group_recommendations_from_user_id_fkey (${profileEmbed}),
          restaurant:restaurants!group_recommendations_restaurant_id_fkey (${briefRestaurantColumns})
        `)
                .order('created_at', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to),
            )
          : Promise.resolve([] as GroupRecommendationRow[]),
        wants(parts, 'notifications')
          ? fetchAllRows<NotificationRow>((from, to) =>
              client
                .from('notifications')
                .select(`id, user_id, kind, title, body, actor_id, payload, read_at, created_at, actor:profiles!notifications_actor_id_fkey (${profileEmbed})`)
                .order('created_at', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to),
            )
          : Promise.resolve([] as NotificationRow[]),
      ])
    const snapshot: Snapshot = {
      restaurants: restaurants.map(mapRestaurant),
      dishes: dishes.map(mapDish),
      friendships: friendships.map(mapFriendship),
      recommendations: recommendations.map(mapRecommendation),
      wantToTry: wantToTry.map(mapWant),
      groups: groups.map(mapGroup),
      groupMembers: groupMembers.map(mapGroupMember),
      groupRecommendations: groupRecommendations.map(mapGroupRecommendation),
      notifications: notifications.map(mapNotification),
    }
    return snapshot
  },

  async saveRestaurant(input, id) {
    const clean = validateRestaurant(input)
    const client = requireClient()
    const me = await currentUser()
    const duplicate = await client
      .from('restaurants')
      .select('id, name, city, state')
      .ilike('name', escapeIlike(clean.name))
    if (duplicate.error) throw new AppError(friendlyError(duplicate.error))
    const clash = ((duplicate.data ?? []) as { id: string; name: string; city: string; state: string }[]).find(
      (restaurant) => restaurant.id !== id && sameRestaurantPlace(restaurant, clean),
    )
    if (clash) throw new AppError(`${clash.name} is already on the list. Open that place instead of adding it twice.`)

    if (id) {
      const { data, error } = await client
        .from('restaurants')
        .update(cleanColumns(clean, true))
        .eq('id', id)
        .select(restaurantColumns)
        .maybeSingle()
      if (error) throw new AppError(friendlyError(error))
      if (!data) throw new AppError('You can only edit a restaurant you added.')
      return mapRestaurant(data as RestaurantRow)
    }
    const { data, error } = await client
      .from('restaurants')
      .insert({ ...cleanColumns(clean, false), created_by: me.id })
      .select(restaurantColumns)
      .single()
    if (error) throw new AppError(friendlyError(error))
    return mapRestaurant(data as RestaurantRow)
  },

  async deleteRestaurant(id) {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.from('restaurants').delete().eq('id', id).select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('You can only delete a restaurant you added.')
  },

  async saveDish(input, id) {
    const clean = validateDish(input)
    const client = requireClient()
    const me = await currentUser()
    const payload = {
      restaurant_id: clean.restaurantId,
      dish_name: clean.dishName,
      category: clean.category,
      verdict: clean.verdict,
      rating: clean.rating,
      must_order_again: clean.mustOrderAgain,
      notes: clean.notes,
      tried_at: clean.triedAt,
    }
    if (id) {
      const { data, error } = await client.from('dish_entries').update(payload).eq('id', id).eq('user_id', me.id).select('id')
      if (error) throw new AppError(friendlyError(error))
      if (!data || data.length === 0) throw new AppError('You can only edit a dish you logged.')
      return { id, match: null, nearbyRecs: [] }
    }
    const { data, error } = await client
      .from('dish_entries')
      .insert({ ...payload, user_id: me.id })
      .select('id, restaurant_id, dish_name, matched_recommendation_id, matched_group_recommendation_id, recommender_id, created_at')
      .single()
    if (error) throw new AppError(friendlyError(error))
    return dishSaveResultFromRow(client, me.id, data as DishRow)
  },

  async linkDishRecommendation(dishId, kind, recommendationId) {
    const client = requireClient()
    await currentUser()
    const { error } = await client.rpc('link_dish_recommendation', {
      p_dish_id: dishId,
      p_kind: kind,
      p_recommendation_id: recommendationId,
    })
    if (error) throw new AppError(friendlyError(error))
  },

  async thankRecommender(dishId) {
    const client = requireClient()
    await currentUser()
    const { error } = await client.rpc('thank_recommender', { p_dish_id: dishId })
    if (error) throw new AppError(friendlyError(error))
  },

  async markNotificationRead(id) {
    const client = requireClient()
    await currentUser()
    const { error } = await client.rpc('mark_notification_read', { p_id: id })
    if (error) throw new AppError(friendlyError(error))
  },

  async markAllNotificationsRead() {
    const client = requireClient()
    await currentUser()
    const { error } = await client.rpc('mark_all_notifications_read')
    if (error) throw new AppError(friendlyError(error))
  },

  async listMonthlyExplorers() {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.rpc('friends_monthly_explorers')
    if (error) throw new AppError(friendlyError(error))
    return (Array.isArray(data) ? data : []).map(mapExplorer).filter((item): item is ExplorerStanding => item !== null)
  },

  async deleteDish(id) {
    const client = requireClient()
    const me = await currentUser()
    const { data, error } = await client.from('dish_entries').delete().eq('id', id).eq('user_id', me.id).select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('You can only delete a dish you logged.')
  },

  async sendFriendRequest(handle) {
    const cleanHandle = normalizeHandle(handle)
    if (!/^[a-z0-9_]{3,20}$/.test(cleanHandle)) {
      throw new AppError('Handles are 3–20 characters: letters, numbers, and underscores.')
    }
    const client = requireClient()
    const me = await currentUser()
    const profileRes = await client.from('profiles').select('id, handle').eq('handle', cleanHandle).maybeSingle()
    if (profileRes.error) throw new AppError(friendlyError(profileRes.error))
    if (!profileRes.data) throw new AppError(`No one with @${cleanHandle} is here yet.`)
    if (profileRes.data.id === me.id) throw new AppError('That’s you — no need to add yourself.')
    const friendsRes = await client.from('friendships').select('id, requester_id, addressee_id, status')
    if (friendsRes.error) throw new AppError(friendlyError(friendsRes.error))
    const existing = (friendsRes.data ?? []).find(
      (friendship) =>
        (friendship.requester_id === me.id && friendship.addressee_id === profileRes.data!.id) ||
        (friendship.requester_id === profileRes.data!.id && friendship.addressee_id === me.id),
    )
    if (existing?.status === 'accepted') throw new AppError(`You’re already friends with @${cleanHandle}.`)
    if (existing?.requester_id === me.id) throw new AppError('You already sent that request.')
    if (existing) throw new AppError('They already asked you. Accept the request instead.')
    const { error } = await client.from('friendships').insert({
      requester_id: me.id,
      addressee_id: profileRes.data.id,
      status: 'pending',
    })
    if (error) throw new AppError(friendlyError(error))
  },

  async sendFriendRequestToUser(userId) {
    const client = requireClient()
    const me = await currentUser()
    if (userId === me.id) throw new AppError('That’s you — no need to add yourself.')
    const profileRes = await client.from('profiles').select('id, handle').eq('id', userId).maybeSingle()
    if (profileRes.error) throw new AppError(friendlyError(profileRes.error))
    if (!profileRes.data) throw new AppError('That person is gone.')
    await supabaseApi.sendFriendRequest(profileRes.data.handle)
  },

  async getOrCreateMyInvite() {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.rpc('get_or_create_my_invite')
    if (error) throw new AppError(friendlyError(error))
    const token = normalizeInviteToken(typeof data === 'string' ? data : '')
    if (!token) throw new AppError('Could not load your invite link.')
    return token
  },

  async resetMyInvite() {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.rpc('reset_my_invite')
    if (error) throw new AppError(friendlyError(error))
    const token = normalizeInviteToken(typeof data === 'string' ? data : '')
    if (!token) throw new AppError('Could not reset your invite link.')
    return token
  },

  async lookupFriendInvite(token) {
    const clean = normalizeInviteToken(token)
    if (!clean) return null
    const client = requireClient()
    const { data, error } = await client.rpc('lookup_friend_invite', { p_token: clean })
    if (error) throw new AppError(friendlyError(error))
    const row = Array.isArray(data) ? data[0] : data
    return mapInviteProfile(row)
  },

  async acceptFriendInvite(token) {
    const clean = normalizeInviteToken(token)
    if (!clean) return { status: 'invalid', inviter: null }
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.rpc('accept_friend_invite', { p_token: clean })
    if (error) throw new AppError(friendlyError(error))
    return mapInviteAccept(data)
  },

  async listFriendSuggestions() {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.rpc('people_you_may_know')
    if (error) throw new AppError(friendlyError(error))
    return (Array.isArray(data) ? data : []).map(mapSuggestion).filter((item): item is FriendSuggestion => item !== null)
  },

  async dismissFriendSuggestion(userId) {
    const client = requireClient()
    await currentUser()
    const { error } = await client.rpc('dismiss_friend_suggestion', { p_suggested_id: userId })
    if (error) throw new AppError(friendlyError(error))
  },

  async acceptFriendRequest(id) {
    const client = requireClient()
    const me = await currentUser()
    const { data, error } = await client
      .from('friendships')
      .update({ status: 'accepted' })
      .eq('id', id)
      .eq('addressee_id', me.id)
      .eq('status', 'pending')
      .select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('That request isn’t waiting on you.')
  },

  async removeFriendship(id) {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.from('friendships').delete().eq('id', id).select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('That friendship is not yours to change.')
  },

  async sendRecommendation(input) {
    const clean = validateRecommendation(input)
    const client = requireClient()
    const me = await currentUser()
    if (clean.toUserId === me.id) throw new AppError('Pick a friend, not yourself.')
    const friendsRes = await client.from('friendships').select('requester_id, addressee_id, status').eq('status', 'accepted')
    if (friendsRes.error) throw new AppError(friendlyError(friendsRes.error))
    const friends = (friendsRes.data ?? []).some(
      (friendship) =>
        (friendship.requester_id === me.id && friendship.addressee_id === clean.toUserId) ||
        (friendship.requester_id === clean.toUserId && friendship.addressee_id === me.id),
    )
    if (!friends) throw new AppError('You can only recommend a dish to a friend.')
    await assertOwnDish(clean.dishEntryId, me.id)
    const { error } = await client.from('recommendations').insert({
      from_user_id: me.id,
      to_user_id: clean.toUserId,
      restaurant_id: clean.restaurantId,
      dish_name: clean.dishName,
      note: clean.note,
      dish_entry_id: clean.dishEntryId,
    })
    if (error) throw new AppError(friendlyError(error))
  },

  async dismissRecommendation(id) {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.from('recommendations').delete().eq('id', id).select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('That recommendation is not yours.')
  },

  async saveWantToTry(input) {
    const clean = validateWantToTry(input)
    const client = requireClient()
    const me = await currentUser()
    const { error } = await client.from('want_to_try').insert({
      user_id: me.id,
      restaurant_id: clean.restaurantId,
      dish_name: clean.dishName,
      note: clean.note,
      recommendation_id: clean.recommendationId,
    })
    if (error) throw new AppError(friendlyError(error))
  },

  async removeWantToTry(id) {
    const client = requireClient()
    const me = await currentUser()
    const { data, error } = await client.from('want_to_try').delete().eq('id', id).eq('user_id', me.id).select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('That item is not on your list.')
  },

  async createGroup(input) {
    const clean = validateGroup(input)
    const client = requireClient()
    const me = await currentUser()
    const { data, error } = await client
      .from('groups')
      .insert({
        created_by: me.id,
        name: clean.name,
        description: clean.description,
        city: clean.city,
        state: clean.state,
      })
      .select(groupColumns)
      .single()
    if (error) throw new AppError(friendlyError(error))
    return mapGroup(data as GroupRow)
  },

  async requestToJoin(groupId) {
    const client = requireClient()
    const me = await currentUser()
    const existing = await client.from('group_members').select('id, status').eq('group_id', groupId).eq('user_id', me.id).maybeSingle()
    if (existing.error) throw new AppError(friendlyError(existing.error))
    if (existing.data?.status === 'approved') throw new AppError('You’re already in this group.')
    if (existing.data?.status === 'pending') throw new AppError('You already asked to join.')
    if (existing.data?.status === 'declined') {
      const { data, error } = await client
        .from('group_members')
        .update({ status: 'pending', role: 'member' })
        .eq('id', existing.data.id)
        .select('id')
      if (error) throw new AppError(friendlyError(error))
      if (!data || data.length === 0) throw new AppError('That request could not be sent.')
      return
    }
    const { error } = await client.from('group_members').insert({
      group_id: groupId,
      user_id: me.id,
      role: 'member',
      status: 'pending',
    })
    if (error) throw new AppError(friendlyError(error))
  },

  async reviewJoinRequest(memberId, decision) {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client
      .from('group_members')
      .update({ status: decision, role: 'member' })
      .eq('id', memberId)
      .eq('status', 'pending')
      .select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('That request isn’t waiting on you.')
  },

  async removeGroupMember(memberId) {
    const client = requireClient()
    const me = await currentUser()
    const { data, error } = await client.from('group_members').delete().eq('id', memberId).neq('user_id', me.id).select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('You can only remove a member of a group you admin.')
  },

  async promoteGroupMember(memberId) {
    const client = requireClient()
    const me = await currentUser()
    const { data, error } = await client
      .from('group_members')
      .update({ role: 'admin' })
      .eq('id', memberId)
      .eq('status', 'approved')
      .neq('user_id', me.id)
      .select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('Promote someone who has already joined.')
  },

  async leaveGroup(groupId) {
    const client = requireClient()
    const me = await currentUser()
    const { data, error } = await client.from('group_members').delete().eq('group_id', groupId).eq('user_id', me.id).select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('You are not in that group.')
  },

  async archiveGroup(groupId) {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client
      .from('groups')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', groupId)
      .select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('Only a group admin can archive or restore this group.')
  },

  async unarchiveGroup(groupId) {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.from('groups').update({ archived_at: null }).eq('id', groupId).select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('Only a group admin can archive or restore this group.')
  },

  async deleteGroup(groupId) {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.from('groups').delete().eq('id', groupId).select('id')
    if (error) throw new AppError(friendlyError(error))
    if (!data || data.length === 0) throw new AppError('Only a group admin can delete this group.')
  },

  async getAdminDashboard() {
    const client = requireClient()
    await currentUser()
    const { data, error } = await client.rpc('admin_get_dashboard_metrics')
    if (error) throw new AppError(friendlyError(error))
    return mapAdminDashboard(data)
  },

  async manageAdminGroup(groupId: string, action: AdminGroupAction, name?: string) {
    const client = requireClient()
    await currentUser()
    const { error } = await client.rpc('admin_manage_group', {
      p_group_id: groupId,
      p_action: action,
      p_name: name ?? null,
    })
    if (error) throw new AppError(friendlyError(error))
  },

  async sendGroupRecommendation(input) {
    const clean = validateGroupRecommendation(input)
    const client = requireClient()
    const me = await currentUser()
    await assertOwnDish(clean.dishEntryId, me.id)
    const { error } = await client.from('group_recommendations').insert({
      group_id: clean.groupId,
      from_user_id: me.id,
      restaurant_id: clean.restaurantId,
      dish_name: clean.dishName,
      note: clean.note,
      dish_entry_id: clean.dishEntryId,
    })
    if (error) throw new AppError(friendlyError(error))
  },
} satisfies AppApi

function cleanColumns(
  input: { name: string; cuisine: string; city: string; state: string; notes: string; latitude?: number | null; longitude?: number | null },
  keepExistingCoords: boolean,
) {
  const columns: Record<string, string | number | null> = {
    name: input.name,
    cuisine: input.cuisine,
    city: input.city,
    state: input.state,
    notes: input.notes,
  }
  if (!keepExistingCoords || input.latitude != null || input.longitude != null) {
    columns.latitude = input.latitude ?? null
    columns.longitude = input.longitude ?? null
  }
  return columns
}

function mapAdminDashboard(raw: unknown): AdminDashboard {
  const data = (raw ?? {}) as Record<string, unknown>
  const kpis = (data.kpis ?? {}) as Record<string, number>
  return {
    kpis: {
      totalUsers: Number(kpis.total_users ?? 0),
      activeLoggers: Number(kpis.active_loggers ?? 0),
      totalRestaurants: Number(kpis.total_restaurants ?? 0),
      totalDishes: Number(kpis.total_dishes ?? 0),
      totalRecommendations: Number(kpis.total_recommendations ?? 0),
      totalActiveGroups: Number(kpis.total_active_groups ?? 0),
    },
    topCities: asArray(data.top_cities).map((row) => ({
      city: String(row.city ?? ''),
      state: String(row.state ?? ''),
      restaurantCount: Number(row.restaurant_count ?? 0),
      dishCount: Number(row.dish_count ?? 0),
    })),
    topRestaurants: asArray(data.top_restaurants).map((row) => ({
      id: String(row.id ?? ''),
      name: String(row.name ?? ''),
      city: String(row.city ?? ''),
      state: String(row.state ?? ''),
      lovedCount: Number(row.loved_count ?? 0),
    })),
    topDishes: asArray(data.top_dishes).map((row) => ({
      dishName: String(row.dish_name ?? ''),
      restaurantName: String(row.restaurant_name ?? ''),
      restaurantId: String(row.restaurant_id ?? ''),
      lovedCount: Number(row.loved_count ?? 0),
    })),
    recentSignups: asArray(data.recent_signups).map((row) => ({
      id: String(row.id ?? ''),
      displayName: String(row.display_name ?? ''),
      handle: String(row.handle ?? ''),
      createdAt: String(row.created_at ?? ''),
    })),
    groups: asArray(data.groups).map((row) => ({
      id: String(row.id ?? ''),
      name: String(row.name ?? ''),
      city: String(row.city ?? ''),
      state: String(row.state ?? ''),
      createdAt: String(row.created_at ?? ''),
      archivedAt: row.archived_at ? String(row.archived_at) : null,
      createdBy: row.created_by ? String(row.created_by) : null,
      creatorName: String(row.creator_name ?? 'Unknown'),
      creatorHandle: String(row.creator_handle ?? ''),
      memberCount: Number(row.member_count ?? 0),
      pendingCount: Number(row.pending_count ?? 0),
    })),
    groupLimitUsers: asArray(data.group_limit_users).map((row) => ({
      id: String(row.id ?? ''),
      displayName: String(row.display_name ?? ''),
      handle: String(row.handle ?? ''),
      activeGroupCount: Number(row.active_group_count ?? 0),
    })),
  }
}

function asArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : []
}

function mapInviteProfile(raw: unknown): PublicProfile | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  if (typeof row.id !== 'string' || typeof row.display_name !== 'string' || typeof row.handle !== 'string') return null
  return {
    id: row.id,
    displayName: row.display_name,
    handle: row.handle,
    avatarColor: typeof row.avatar_color === 'string' ? row.avatar_color : '#9E3F22',
    avatarUrl: typeof row.avatar_url === 'string' ? row.avatar_url : null,
    rank: asRank(typeof row.rank === 'string' ? row.rank : null),
    points: typeof row.points === 'number' ? row.points : 0,
  }
}

function mapInviteAccept(raw: unknown): InviteAcceptResult {
  const data = (raw ?? {}) as Record<string, unknown>
  const status = data.status
  const allowed: InviteAcceptStatus[] = ['requested', 'accepted', 'already_friends', 'outgoing_pending', 'self', 'invalid']
  return {
    status: allowed.includes(status as InviteAcceptStatus) ? (status as InviteAcceptStatus) : 'invalid',
    inviter: mapInviteProfile(data.inviter),
  }
}

interface NotificationRow {
  id: string
  user_id: string
  kind: string
  title: string
  body: string
  actor_id: string | null
  payload: Record<string, unknown> | null
  read_at: string | null
  created_at: string
  actor?: ProfileRow | ProfileRow[] | null
}

const NOTIFICATION_KINDS: NotificationKind[] = [
  'rec_tried',
  'kudos',
  'rank_up',
  'friend_accepted',
  'invite_accepted',
  'group_join_accepted',
]

function mapNotification(row: NotificationRow): AppNotification {
  return {
    id: row.id,
    userId: row.user_id,
    kind: NOTIFICATION_KINDS.includes(row.kind as NotificationKind) ? (row.kind as NotificationKind) : 'rank_up',
    title: row.title,
    body: row.body ?? '',
    actorId: row.actor_id,
    payload: row.payload ?? {},
    readAt: row.read_at,
    createdAt: row.created_at,
    actor: mapPublic(one(row.actor)),
  }
}

function mapExplorer(raw: unknown): ExplorerStanding | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  if (typeof row.user_id !== 'string' || typeof row.display_name !== 'string') return null
  return {
    userId: row.user_id,
    displayName: row.display_name,
    handle: typeof row.handle === 'string' ? row.handle : '',
    avatarColor: typeof row.avatar_color === 'string' ? row.avatar_color : '#9E3F22',
    avatarUrl: typeof row.avatar_url === 'string' ? row.avatar_url : null,
    rank: asRank(typeof row.rank === 'string' ? row.rank : null),
    points: Number(row.points ?? 0),
    newSpots: Number(row.new_spots ?? 0),
  }
}

async function dishSaveResultFromRow(
  client: ReturnType<typeof requireClient>,
  userId: string,
  row: DishRow,
): Promise<DishSaveResult> {
  const [direct, group] = await Promise.all([
    client.from('recommendations').select('id, from_user_id, restaurant_id, dish_name, created_at').eq('to_user_id', userId),
    client.from('group_recommendations').select('id, from_user_id, restaurant_id, dish_name, created_at'),
  ])
  raise(direct.error)
  raise(group.error)
  const candidates: RecCandidate[] = [
    ...((direct.data ?? []) as { id: string; from_user_id: string; restaurant_id: string; dish_name: string; created_at: string }[]).map(
      (item) => ({
        id: item.id,
        kind: 'direct' as const,
        fromUserId: item.from_user_id,
        restaurantId: item.restaurant_id,
        dishName: item.dish_name,
        createdAt: item.created_at,
      }),
    ),
    ...((group.data ?? []) as { id: string; from_user_id: string; restaurant_id: string; dish_name: string; created_at: string }[]).map(
      (item) => ({
        id: item.id,
        kind: 'group' as const,
        fromUserId: item.from_user_id,
        restaurantId: item.restaurant_id,
        dishName: item.dish_name,
        createdAt: item.created_at,
      }),
    ),
  ]
  const input = { userId, restaurantId: row.restaurant_id, dishName: row.dish_name }
  const matchedId = row.matched_recommendation_id ?? row.matched_group_recommendation_id
  const matched = matchedId ? candidates.find((item) => item.id === matchedId) ?? matchingRecommendations(candidates, input)[0] : clearRecommendationMatch(candidates, input)
  const toMatch = (item: RecCandidate): RecMatch => ({
    kind: item.kind,
    recommendationId: item.id,
    recommenderId: item.fromUserId,
    dishName: item.dishName,
    restaurantId: item.restaurantId,
    createdAt: item.createdAt,
  })
  return {
    id: row.id,
    match: matched ? toMatch(matched) : null,
    nearbyRecs: matched ? [] : restaurantRecsForPrompt(candidates, input).map(toMatch),
  }
}

function mapSuggestion(raw: unknown): FriendSuggestion | null {
  const profile = mapInviteProfile(raw)
  if (!profile || !raw || typeof raw !== 'object') return null
  const mutual = Number((raw as Record<string, unknown>).mutual_count ?? 0)
  return { ...profile, mutualCount: Number.isFinite(mutual) ? mutual : 0 }
}
