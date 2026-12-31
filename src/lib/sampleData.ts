import type { AppNotification, DishEntry, FoodGroup, Friendship, GroupMember, GroupRecommendation, RankId, Recommendation, Restaurant, WantToTry } from '../types'
import { demoAvatarDataUrl } from './demoAvatars'
import { recomputeDemoRewards, seedDemoNotifications } from './demoRewards'
import { daysAgoISODate, daysAgoTimestamp } from './format'

export interface DemoUser {
  id: string
  email: string
  password: string
  displayName: string
  handle: string
  avatarColor: string
  avatarUrl: string | null
  isAdmin: boolean
  createdAt: string
  points: number
  rank: RankId | null
}

export interface DemoState {
  users: DemoUser[]
  sessionUserId: string | null
  restaurants: Restaurant[]
  dishes: DishEntry[]
  friendships: Friendship[]
  recommendations: Recommendation[]
  wantToTry: WantToTry[]
  groups: FoodGroup[]
  groupMembers: GroupMember[]
  groupRecommendations: GroupRecommendation[]
  inviteTokens: Record<string, string>
  dismissedSuggestions: Record<string, string[]>
  notifications: AppNotification[]
}

const EDDIE = '11111111-1111-4111-8111-111111111111'
const MAYA = '22222222-2222-4222-8222-222222222222'
const JORDAN = '33333333-3333-4333-8333-333333333333'
const SAM = '44444444-4444-4444-8444-444444444444'
const PRIYA = '55555555-5555-4555-8555-555555555555'
const RILEY = '66666666-6666-4666-8666-666666666666'
const CASEY = '77777777-7777-4777-8777-777777777777'

export const DEMO_INVITE_TOKENS: Record<string, string> = {
  [EDDIE]: '7c3e9a1f0b8d4e26c5a9173f8e2d0b4a6c91',
  [MAYA]: '4f8a2c1e9d0b7a3651e4c8f2a9d0b3e7c156',
  [JORDAN]: '91b0c4d7e2a5386f0c1d9e4b7a2f6083c5d1',
  [SAM]: '2d6e8a0c4f1b3957d8e0a2c4f6b8d0e2a4c6',
  [PRIYA]: '8a1c3e5f7092b4d6e8f0a2c4d6e8f0a2c4d6',
  [RILEY]: '5b7d9f1a3c5e7092b4d6f8a0c2e4f6a8b0d2',
  [CASEY]: '0c2e4a6c8e0f2a4c6e8f0a2c4e6f8a0c2e4f',
}

const OSTERIA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
const LANTERN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
const COAL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'
const DAYLILY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'
const HARBOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5'
const LORO = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6'

const RISOTTO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01'
const CAKE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'
const OCTOPUS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'
const TIRAMISU = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04'
const CRISPY = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05'
const CURRY = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb06'
const LYCHEE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb07'
const NOODLES = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb08'
const CLAM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb09'
const ICEBOX = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb10'
const SCALLION = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'
const FLY = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb12'
const THREECUP = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb13'
const OYSTERS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb14'
const BRISKET = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb15'

const REC_CRAB = 'cccccccc-cccc-4ccc-8ccc-cccccccccc01'
const REC_CHICKEN = 'cccccccc-cccc-4ccc-8ccc-cccccccccc02'
const REC_RICE = 'cccccccc-cccc-4ccc-8ccc-cccccccccc03'

const WANT_CRAB = 'dddddddd-dddd-4ddd-8ddd-dddddddddd01'
const WANT_CUCUMBER = 'dddddddd-dddd-4ddd-8ddd-dddddddddd02'

const SUPPER = 'ffffffff-ffff-4fff-8fff-fffffffffff1'
const AUSTIN = 'ffffffff-ffff-4fff-8fff-fffffffffff2'
const NOODLE = 'ffffffff-ffff-4fff-8fff-fffffffffff3'

export const DEMO_EDDIE_ID = EDDIE

export function createSeed(): DemoState {
  const state = buildSeed()
  recomputeDemoRewards(state)
  seedDemoNotifications(state)
  return state
}

function buildSeed(): DemoState {
  const users: DemoUser[] = [
    user(EDDIE, 'eddie@demo.local', 'Eddie', 'eddie', '#9E3F22', 40, null, true),
    user(MAYA, 'maya@demo.local', 'Maya Chen', 'maya', '#2C5A38', 50, demoAvatarDataUrl('MC', '#2C5A38', '#E5F0E6')),
    user(JORDAN, 'jordan@demo.local', 'Jordan Hale', 'jordan', '#2C4564', 48, demoAvatarDataUrl('JH', '#2C4564', '#F6F0E6')),
    user(SAM, 'sam@demo.local', 'Sam Okonkwo', 'sam', '#A85A12', 36),
    user(PRIYA, 'priya@demo.local', 'Priya Shah', 'priya', '#593E66', 4),
    user(RILEY, 'riley@demo.local', 'Riley Cho', 'riley', '#3D5A4C', 18),
    user(CASEY, 'casey@demo.local', 'Casey Nguyen', 'casey', '#6B3A4A', 11),
  ]

  const restaurants: Restaurant[] = [
    place(OSTERIA, EDDIE, 'Osteria Mare', 'Italian', 'San Francisco', 'CA', 'North Beach', 'Ask for the counter if there are two of you. They will tell you what to skip.', 30, 6, 37.7999, -122.4075),
    place(LANTERN, MAYA, 'Lantern Room', 'Thai', 'San Francisco', 'CA', 'Mission', 'No reservations. Put your name in and walk to the park.', 20, 2, 37.7599, -122.4148),
    place(COAL, EDDIE, 'Little Coal', 'Pizza', 'New York', 'NY', 'West Village', 'Cash only. They turn the oven down after 9.', 40, 15, 40.7359, -74.0036),
    place(DAYLILY, MAYA, 'Daylily', 'Taiwanese', 'San Francisco', 'CA', 'Outer Sunset', 'The fermented chili is no joke. Maya can handle it.', 25, 8, 37.7532, -122.4944),
    place(HARBOR, SAM, 'Harbor & Rye', 'Seafood', 'San Francisco', 'CA', 'Embarcadero', 'Sit outside if the wind is down. Oysters change daily.', 18, 4, 37.7955, -122.3937),
    place(LORO, MAYA, 'Loro', 'Texas BBQ', 'Austin', 'TX', '', 'Order at the counter. The burnt ends go fast.', 12, 5, 30.2849, -97.7431),
  ]

  const dishes: DishEntry[] = [
    entry(RISOTTO, EDDIE, OSTERIA, 'Cacio e pepe risotto', 'main', 'loved', 5, true, 'They finish it tableside. Don’t add pepper — it’s already right.', 6),
    entry(CAKE, EDDIE, OSTERIA, 'Olive oil cake', 'dessert', 'liked', 4, false, 'Good with an espresso. Not life-changing.', 6),
    entry(OCTOPUS, MAYA, OSTERIA, 'Grilled octopus', 'appetizer', 'loved', 5, true, 'The chili oil on the side is the whole point. Get bread.', 12),
    entry(TIRAMISU, JORDAN, OSTERIA, 'Tiramisu', 'dessert', 'loved', 5, true, 'Lighter than it looks. Share it, or don’t. I didn’t.', 20),
    entry(CRISPY, EDDIE, LANTERN, 'Crispy rice salad', 'appetizer', 'loved', 5, true, 'Salty, sour, and loud. Order it before anything else.', 3),
    entry(CURRY, EDDIE, LANTERN, 'Green curry with rockfish', 'main', 'liked', 4, false, 'Ask for medium. Hot covers up the basil.', 3),
    entry(LYCHEE, SAM, LANTERN, 'Lychee cooler', 'drink', 'loved', 4, true, 'Not too sweet. Get it with anything fried.', 9),
    entry(NOODLES, MAYA, LANTERN, 'Boat noodles', 'main', 'loved', 5, true, 'Dark, herbal broth. Ask for the extra noodles.', 2),
    entry(CLAM, EDDIE, COAL, 'Clam pie', 'main', 'loved', 5, true, 'No substitutions. Eat it the minute it lands.', 15),
    entry(ICEBOX, JORDAN, COAL, 'Icebox cake', 'dessert', 'liked', 3, false, 'Fine if you still have room. I usually don’t.', 15),
    entry(SCALLION, EDDIE, DAYLILY, 'Scallion pancake with egg', 'appetizer', 'liked', 4, false, 'Crisp edges, soft middle. A safe start.', 8),
    entry(FLY, EDDIE, DAYLILY, 'Fly’s head', 'main', 'skip', 2, false, 'Too funky for me. Order it if you like chopped fermented greens.', 8),
    entry(THREECUP, MAYA, DAYLILY, 'Three cup chicken', 'main', 'loved', 5, true, 'Sweet basil, soy, and sesame. This is the one to copy at home.', 8),
    entry(OYSTERS, SAM, HARBOR, 'Oysters, half dozen', 'appetizer', 'loved', 5, true, 'Ask what is briniest today and start there.', 4),
    entry(BRISKET, MAYA, LORO, 'Brisket burnt ends', 'main', 'loved', 5, true, 'Pepper jelly on the side. Get the cornbread if it’s still warm.', 5),
  ]

  const friendships: Friendship[] = [
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01', EDDIE, MAYA, 'accepted', 45),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02', JORDAN, EDDIE, 'accepted', 42),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03', EDDIE, SAM, 'accepted', 30),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee04', MAYA, JORDAN, 'accepted', 28),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee05', SAM, MAYA, 'accepted', 22),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee06', JORDAN, SAM, 'accepted', 16),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee07', PRIYA, EDDIE, 'pending', 1),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee08', MAYA, RILEY, 'accepted', 14),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee09', JORDAN, RILEY, 'accepted', 12),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee10', SAM, CASEY, 'accepted', 9),
  ]

  const recommendations: Recommendation[] = [
    {
      id: REC_CRAB,
      fromUserId: JORDAN,
      toUserId: EDDIE,
      restaurantId: HARBOR,
      dishName: 'Brown butter crab roll',
      note: 'Get it with the pickle salad. Trust me over the lobster.',
      dishEntryId: null,
      createdAt: daysAgoTimestamp(1),
    },
    {
      id: REC_CHICKEN,
      fromUserId: MAYA,
      toUserId: EDDIE,
      restaurantId: DAYLILY,
      dishName: 'Three cup chicken',
      note: 'You skipped the fly’s head, but this one is sweet, salty, and perfect.',
      dishEntryId: THREECUP,
      createdAt: daysAgoTimestamp(7),
    },
    {
      id: REC_RICE,
      fromUserId: EDDIE,
      toUserId: SAM,
      restaurantId: LANTERN,
      dishName: 'Crispy rice salad',
      note: 'You’d want this before the lychee cooler.',
      dishEntryId: CRISPY,
      createdAt: daysAgoTimestamp(3),
    },
  ]

  const wantToTry: WantToTry[] = [
    {
      id: WANT_CRAB,
      userId: EDDIE,
      restaurantId: HARBOR,
      dishName: 'Brown butter crab roll',
      note: 'Jordan says get the pickle salad with it.',
      recommendationId: REC_CRAB,
      createdAt: daysAgoTimestamp(1),
    },
    {
      id: WANT_CUCUMBER,
      userId: EDDIE,
      restaurantId: LANTERN,
      dishName: 'Chili crisp cucumbers',
      note: 'Maya mentioned these off the menu. Ask if they’re on tonight.',
      recommendationId: null,
      createdAt: daysAgoTimestamp(2),
    },
  ]

  const groups: FoodGroup[] = [
    foodGroup(SUPPER, EDDIE, 'Sunday Supper Club', 'A standing table for people who text the group chat before they book.', 'San Francisco', 'CA', 21),
    foodGroup(AUSTIN, MAYA, 'Austin Weekenders', 'Planning the next trip. Brisket first, arguments about tortillas second.', 'Austin', 'TX', 14),
    foodGroup(NOODLE, JORDAN, 'Noodle Night', 'Weeknight bowls, no reservations, strong opinions about broth.', 'San Francisco', 'CA', 10),
    { ...foodGroup('ffffffff-ffff-4fff-8fff-fffffffffff4', SAM, 'Old Taco Club', 'A duplicate-looking group that was archived after the real one took off.', 'Austin', 'TX', 60), archivedAt: daysAgoTimestamp(8) },
    foodGroup('ffffffff-ffff-4fff-8fff-fffffffffff5', MAYA, 'Maya Pasta Club', 'Weeknight pasta, no speeches.', 'San Francisco', 'CA', 9),
    foodGroup('ffffffff-ffff-4fff-8fff-fffffffffff6', MAYA, 'Maya Dumpling Club', 'Soup dumplings first.', 'San Francisco', 'CA', 8),
    foodGroup('ffffffff-ffff-4fff-8fff-fffffffffff7', MAYA, 'Maya Taco Club', 'Al pastor arguments welcome.', 'Austin', 'TX', 7),
  ]

  const groupMembers: GroupMember[] = [
    member('99999999-9999-4999-8999-999999999901', SUPPER, EDDIE, 'admin', 'approved', 21),
    member('99999999-9999-4999-8999-999999999902', SUPPER, MAYA, 'member', 'approved', 20),
    member('99999999-9999-4999-8999-999999999903', SUPPER, JORDAN, 'member', 'approved', 18),
    member('99999999-9999-4999-8999-999999999904', SUPPER, PRIYA, 'member', 'pending', 1),
    member('99999999-9999-4999-8999-999999999905', AUSTIN, MAYA, 'admin', 'approved', 14),
    member('99999999-9999-4999-8999-999999999906', AUSTIN, SAM, 'member', 'approved', 11),
    member('99999999-9999-4999-8999-999999999907', NOODLE, JORDAN, 'admin', 'approved', 10),
    member('99999999-9999-4999-8999-999999999908', NOODLE, EDDIE, 'member', 'approved', 9),
    member('99999999-9999-4999-8999-999999999909', 'ffffffff-ffff-4fff-8fff-fffffffffff4', SAM, 'admin', 'approved', 60),
    member('99999999-9999-4999-8999-999999999910', 'ffffffff-ffff-4fff-8fff-fffffffffff5', MAYA, 'admin', 'approved', 9),
    member('99999999-9999-4999-8999-999999999911', 'ffffffff-ffff-4fff-8fff-fffffffffff6', MAYA, 'admin', 'approved', 8),
    member('99999999-9999-4999-8999-999999999912', 'ffffffff-ffff-4fff-8fff-fffffffffff7', MAYA, 'admin', 'approved', 7),
  ]

  const groupRecommendations: GroupRecommendation[] = [
    groupRec('abababab-abab-4aba-8aba-ababababab01', SUPPER, MAYA, DAYLILY, 'Three cup chicken', 'Sweet basil, soy, and sesame. This is the one to order if you only get one thing.', THREECUP, 7),
    groupRec('abababab-abab-4aba-8aba-ababababab02', SUPPER, JORDAN, OSTERIA, 'Tiramisu', 'Lighter than it looks. Worth saving room for.', TIRAMISU, 6),
    groupRec('abababab-abab-4aba-8aba-ababababab03', SUPPER, MAYA, LORO, 'Brisket burnt ends', 'If the trip is Austin, start here. Pepper jelly on the side.', BRISKET, 4),
    groupRec('abababab-abab-4aba-8aba-ababababab04', AUSTIN, SAM, LORO, 'Brisket burnt ends', 'Maya was right. Go before the tray is gone.', null, 3),
  ]

  return {
    users,
    sessionUserId: EDDIE,
    restaurants,
    dishes,
    friendships,
    recommendations,
    wantToTry,
    groups,
    groupMembers,
    groupRecommendations,
    inviteTokens: { ...DEMO_INVITE_TOKENS },
    dismissedSuggestions: {},
    notifications: [],
  }
}

function user(
  id: string,
  email: string,
  displayName: string,
  handle: string,
  avatarColor: string,
  daysAgo: number,
  avatarUrl: string | null = null,
  isAdmin = false,
): DemoUser {
  return {
    id,
    email,
    password: 'demo',
    displayName,
    handle,
    avatarColor,
    avatarUrl,
    isAdmin,
    createdAt: daysAgoTimestamp(daysAgo),
    points: 0,
    rank: null,
  }
}

function place(
  id: string,
  createdBy: string,
  name: string,
  cuisine: string,
  city: string,
  state: string,
  neighborhood: string,
  notes: string,
  createdDaysAgo: number,
  updatedDaysAgo: number,
  latitude: number | null = null,
  longitude: number | null = null,
): Restaurant {
  return {
    id,
    createdBy,
    name,
    cuisine,
    city,
    state,
    neighborhood,
    notes,
    latitude,
    longitude,
    createdAt: daysAgoTimestamp(createdDaysAgo),
    updatedAt: daysAgoTimestamp(updatedDaysAgo),
  }
}

function foodGroup(
  id: string,
  createdBy: string,
  name: string,
  description: string,
  city: string,
  state: string,
  daysAgo: number,
): FoodGroup {
  return {
    id,
    createdBy,
    name,
    description,
    city,
    state,
    archivedAt: null,
    createdAt: daysAgoTimestamp(daysAgo),
    updatedAt: daysAgoTimestamp(daysAgo),
  }
}

function member(
  id: string,
  groupId: string,
  userId: string,
  role: GroupMember['role'],
  status: GroupMember['status'],
  daysAgo: number,
): GroupMember {
  const stamp = daysAgoTimestamp(daysAgo)
  return { id, groupId, userId, role, status, createdAt: stamp, updatedAt: stamp }
}

function groupRec(
  id: string,
  groupId: string,
  fromUserId: string,
  restaurantId: string,
  dishName: string,
  note: string,
  dishEntryId: string | null,
  daysAgo: number,
): GroupRecommendation {
  return {
    id,
    groupId,
    fromUserId,
    restaurantId,
    dishName,
    note,
    dishEntryId,
    createdAt: daysAgoTimestamp(daysAgo),
  }
}

function entry(
  id: string,
  userId: string,
  restaurantId: string,
  dishName: string,
  category: DishEntry['category'],
  verdict: DishEntry['verdict'],
  rating: number | null,
  mustOrderAgain: boolean,
  notes: string,
  daysAgo: number,
): DishEntry {
  const stamp = daysAgoTimestamp(daysAgo)
  return {
    id,
    userId,
    restaurantId,
    dishName,
    category,
    verdict,
    rating,
    mustOrderAgain,
    notes,
    triedAt: daysAgoISODate(daysAgo),
    createdAt: stamp,
    updatedAt: stamp,
  }
}

function bond(
  id: string,
  requesterId: string,
  addresseeId: string,
  status: Friendship['status'],
  daysAgo: number,
): Friendship {
  const stamp = daysAgoTimestamp(daysAgo)
  return {
    id,
    requesterId,
    addresseeId,
    status,
    createdAt: stamp,
    updatedAt: stamp,
  }
}
