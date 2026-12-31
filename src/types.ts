export type Verdict = 'loved' | 'liked' | 'skip'
export type Category = 'appetizer' | 'main' | 'side' | 'dessert' | 'drink'
export type FriendshipStatus = 'pending' | 'accepted'
export type GroupRole = 'admin' | 'member'
export type GroupMemberStatus = 'pending' | 'approved' | 'declined'
export type RankId = 'Taster' | 'Regular' | 'Foodie' | 'Connoisseur' | 'Critic' | 'DILT Legend'
export type NotificationKind =
  | 'rec_tried'
  | 'kudos'
  | 'rank_up'
  | 'friend_accepted'
  | 'invite_accepted'
  | 'group_join_accepted'

export interface PublicProfile {
  id: string
  displayName: string
  handle: string
  avatarColor: string
  avatarUrl: string | null
  rank?: RankId | null
  points?: number
}

export interface Profile extends PublicProfile {
  email?: string
  createdAt: string
  isAdmin: boolean
}

export interface Restaurant {
  id: string
  createdBy: string | null
  name: string
  cuisine: string
  city: string
  state: string
  neighborhood: string
  notes: string
  latitude: number | null
  longitude: number | null
  createdAt: string
  updatedAt: string
  creator?: PublicProfile
}

export interface DishEntry {
  id: string
  userId: string
  restaurantId: string
  dishName: string
  category: Category
  verdict: Verdict
  rating: number | null
  mustOrderAgain: boolean
  notes: string
  triedAt: string
  createdAt: string
  updatedAt: string
  matchedRecommendationId?: string | null
  matchedGroupRecommendationId?: string | null
  recommenderId?: string | null
  thankedAt?: string | null
  author?: PublicProfile
  restaurant?: Restaurant
  recommender?: PublicProfile
}

export interface RecMatch {
  kind: 'direct' | 'group'
  recommendationId: string
  recommenderId: string
  dishName: string
  restaurantId: string
  createdAt: string
}

export interface DishSaveResult {
  id: string
  match: RecMatch | null
  nearbyRecs: RecMatch[]
}

export interface AppNotification {
  id: string
  userId: string
  kind: NotificationKind
  title: string
  body: string
  actorId: string | null
  payload: Record<string, unknown>
  readAt: string | null
  createdAt: string
  actor?: PublicProfile
}

export interface ExplorerStanding {
  userId: string
  displayName: string
  handle: string
  avatarColor: string
  avatarUrl: string | null
  rank: RankId | null
  points: number
  newSpots: number
}

export interface Friendship {
  id: string
  requesterId: string
  addresseeId: string
  status: FriendshipStatus
  createdAt: string
  updatedAt: string
  requester?: PublicProfile
  addressee?: PublicProfile
}

export interface FriendSuggestion extends PublicProfile {
  mutualCount: number
}

export type InviteAcceptStatus =
  | 'requested'
  | 'accepted'
  | 'already_friends'
  | 'outgoing_pending'
  | 'self'
  | 'invalid'

export interface InviteAcceptResult {
  status: InviteAcceptStatus
  inviter: PublicProfile | null
}

export interface Recommendation {
  id: string
  fromUserId: string
  toUserId: string
  restaurantId: string
  dishName: string
  note: string
  dishEntryId: string | null
  createdAt: string
  fromUser?: PublicProfile
  toUser?: PublicProfile
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'cuisine' | 'city' | 'state' | 'neighborhood'>
}

export interface WantToTry {
  id: string
  userId: string
  restaurantId: string
  dishName: string
  note: string
  recommendationId: string | null
  createdAt: string
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'cuisine' | 'city' | 'state' | 'neighborhood'>
}

export interface FoodGroup {
  id: string
  createdBy: string | null
  name: string
  description: string
  city: string
  state: string
  archivedAt: string | null
  createdAt: string
  updatedAt: string
  creator?: PublicProfile
}

export interface GroupMember {
  id: string
  groupId: string
  userId: string
  role: GroupRole
  status: GroupMemberStatus
  createdAt: string
  updatedAt: string
  profile?: PublicProfile
}

export interface GroupRecommendation {
  id: string
  groupId: string
  fromUserId: string
  restaurantId: string
  dishName: string
  note: string
  dishEntryId: string | null
  createdAt: string
  fromUser?: PublicProfile
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'cuisine' | 'city' | 'state' | 'neighborhood'>
}

export interface Snapshot {
  restaurants: Restaurant[]
  dishes: DishEntry[]
  friendships: Friendship[]
  recommendations: Recommendation[]
  wantToTry: WantToTry[]
  groups: FoodGroup[]
  groupMembers: GroupMember[]
  groupRecommendations: GroupRecommendation[]
  notifications: AppNotification[]
}

export interface RestaurantInput {
  name: string
  cuisine: string
  city: string
  state: string
  notes: string
  latitude?: number | null
  longitude?: number | null
}

export interface DishInput {
  restaurantId: string
  dishName: string
  category: Category
  verdict: Verdict
  rating: number | null
  mustOrderAgain: boolean
  notes: string
  triedAt: string
}

export interface RecommendationInput {
  toUserId: string
  restaurantId: string
  dishName: string
  note: string
  dishEntryId?: string | null
}

export interface WantToTryInput {
  restaurantId: string
  dishName: string
  note: string
  recommendationId?: string | null
}

export interface GroupInput {
  name: string
  description: string
  city: string
  state: string
}

export interface GroupRecommendationInput {
  groupId: string
  restaurantId: string
  dishName: string
  note: string
  dishEntryId?: string | null
}

export interface SignUpInput {
  email: string
  password: string
  displayName: string
  handle: string
}

export interface ProfileInput {
  displayName: string
  handle: string
  avatarColor: string
}

export interface SignUpResult {
  profile: Profile | null
  needsConfirmation: boolean
}

export type SnapshotPart = keyof Snapshot

export type AuthChange = {
  event: 'signed_in' | 'signed_out' | 'password_recovery' | 'token_refreshed' | 'user_updated'
  userId: string | null
}

export interface AppApi {
  getSession(): Promise<Profile | null>
  signIn(email: string, password: string): Promise<Profile>
  signUp(input: SignUpInput): Promise<SignUpResult>
  signOut(): Promise<void>
  requestPasswordReset(email: string): Promise<void>
  updatePassword(password: string): Promise<Profile>
  subscribeAuth?(listener: (change: AuthChange) => void): () => void
  updateProfile(input: ProfileInput): Promise<Profile>
  uploadAvatar(image: Blob): Promise<Profile>
  removeAvatar(): Promise<Profile>
  loadSnapshot(parts?: SnapshotPart[]): Promise<Snapshot>
  saveRestaurant(input: RestaurantInput, id?: string): Promise<Restaurant>
  deleteRestaurant(id: string): Promise<void>
  saveDish(input: DishInput, id?: string): Promise<DishSaveResult>
  linkDishRecommendation(dishId: string, kind: 'direct' | 'group', recommendationId: string): Promise<void>
  thankRecommender(dishId: string): Promise<void>
  markNotificationRead(id: string): Promise<void>
  markAllNotificationsRead(): Promise<void>
  listMonthlyExplorers(): Promise<ExplorerStanding[]>
  deleteDish(id: string): Promise<void>
  sendFriendRequest(handle: string): Promise<void>
  sendFriendRequestToUser(userId: string): Promise<void>
  acceptFriendRequest(id: string): Promise<void>
  removeFriendship(id: string): Promise<void>
  getOrCreateMyInvite(): Promise<string>
  resetMyInvite(): Promise<string>
  lookupFriendInvite(token: string): Promise<PublicProfile | null>
  acceptFriendInvite(token: string): Promise<InviteAcceptResult>
  listFriendSuggestions(): Promise<FriendSuggestion[]>
  dismissFriendSuggestion(userId: string): Promise<void>
  sendRecommendation(input: RecommendationInput): Promise<void>
  dismissRecommendation(id: string): Promise<void>
  saveWantToTry(input: WantToTryInput): Promise<void>
  removeWantToTry(id: string): Promise<void>
  createGroup(input: GroupInput): Promise<FoodGroup>
  requestToJoin(groupId: string): Promise<void>
  reviewJoinRequest(memberId: string, decision: 'approved' | 'declined'): Promise<void>
  removeGroupMember(memberId: string): Promise<void>
  promoteGroupMember(memberId: string): Promise<void>
  leaveGroup(groupId: string): Promise<void>
  sendGroupRecommendation(input: GroupRecommendationInput): Promise<void>
  archiveGroup(groupId: string): Promise<void>
  unarchiveGroup(groupId: string): Promise<void>
  deleteGroup(groupId: string): Promise<void>
  getAdminDashboard(): Promise<AdminDashboard>
  manageAdminGroup(groupId: string, action: AdminGroupAction, name?: string): Promise<void>
  resetDemo?: () => Promise<void>
}

export type AdminGroupAction = 'rename' | 'archive' | 'unarchive' | 'delete'

export interface AdminKpis {
  totalUsers: number
  activeLoggers: number
  totalRestaurants: number
  totalDishes: number
  totalRecommendations: number
  totalActiveGroups: number
}

export interface AdminCityBreakdown {
  city: string
  state: string
  restaurantCount: number
  dishCount: number
}

export interface AdminLovedRestaurant {
  id: string
  name: string
  city: string
  state: string
  lovedCount: number
}

export interface AdminLovedDish {
  dishName: string
  restaurantName: string
  restaurantId: string
  lovedCount: number
}

export interface AdminSignup {
  id: string
  displayName: string
  handle: string
  createdAt: string
}

export interface AdminGroupRow {
  id: string
  name: string
  city: string
  state: string
  createdAt: string
  archivedAt: string | null
  createdBy: string | null
  creatorName: string
  creatorHandle: string
  memberCount: number
  pendingCount: number
}

export interface AdminGroupLimitUser {
  id: string
  displayName: string
  handle: string
  activeGroupCount: number
}

export interface AdminDashboard {
  kpis: AdminKpis
  topCities: AdminCityBreakdown[]
  topRestaurants: AdminLovedRestaurant[]
  topDishes: AdminLovedDish[]
  recentSignups: AdminSignup[]
  groups: AdminGroupRow[]
  groupLimitUsers: AdminGroupLimitUser[]
}

export const emptySnapshot: Snapshot = {
  restaurants: [],
  dishes: [],
  friendships: [],
  recommendations: [],
  wantToTry: [],
  groups: [],
  groupMembers: [],
  groupRecommendations: [],
  notifications: [],
}
