export type Verdict = 'loved' | 'liked' | 'skip'
export type Category = 'appetizer' | 'main' | 'side' | 'dessert' | 'drink'
export type FriendshipStatus = 'pending' | 'accepted'

export interface PublicProfile {
  id: string
  displayName: string
  handle: string
  avatarColor: string
}

export interface Profile extends PublicProfile {
  email?: string
  createdAt: string
}

export interface Restaurant {
  id: string
  createdBy: string | null
  name: string
  cuisine: string
  neighborhood: string
  notes: string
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
  author?: PublicProfile
  restaurant?: Restaurant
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
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'cuisine' | 'neighborhood'>
}

export interface WantToTry {
  id: string
  userId: string
  restaurantId: string
  dishName: string
  note: string
  recommendationId: string | null
  createdAt: string
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'cuisine' | 'neighborhood'>
}

export interface Snapshot {
  restaurants: Restaurant[]
  dishes: DishEntry[]
  friendships: Friendship[]
  recommendations: Recommendation[]
  wantToTry: WantToTry[]
}

export interface RestaurantInput {
  name: string
  cuisine: string
  neighborhood: string
  notes: string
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

export interface AppApi {
  getSession(): Promise<Profile | null>
  signIn(email: string, password: string): Promise<Profile>
  signUp(input: SignUpInput): Promise<SignUpResult>
  signOut(): Promise<void>
  updateProfile(input: ProfileInput): Promise<Profile>
  loadSnapshot(): Promise<Snapshot>
  saveRestaurant(input: RestaurantInput, id?: string): Promise<Restaurant>
  deleteRestaurant(id: string): Promise<void>
  saveDish(input: DishInput, id?: string): Promise<void>
  deleteDish(id: string): Promise<void>
  sendFriendRequest(handle: string): Promise<void>
  acceptFriendRequest(id: string): Promise<void>
  removeFriendship(id: string): Promise<void>
  sendRecommendation(input: RecommendationInput): Promise<void>
  dismissRecommendation(id: string): Promise<void>
  saveWantToTry(input: WantToTryInput): Promise<void>
  removeWantToTry(id: string): Promise<void>
  resetDemo?: () => Promise<void>
}

export const emptySnapshot: Snapshot = {
  restaurants: [],
  dishes: [],
  friendships: [],
  recommendations: [],
  wantToTry: [],
}
