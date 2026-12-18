import type { DishEntry, Friendship, Recommendation, Restaurant, WantToTry } from '../types'
import { daysAgoISODate, daysAgoTimestamp } from './format'

export interface DemoUser {
  id: string
  email: string
  password: string
  displayName: string
  handle: string
  avatarColor: string
  createdAt: string
}

export interface DemoState {
  users: DemoUser[]
  sessionUserId: string | null
  restaurants: Restaurant[]
  dishes: DishEntry[]
  friendships: Friendship[]
  recommendations: Recommendation[]
  wantToTry: WantToTry[]
}

const EDDIE = '11111111-1111-4111-8111-111111111111'
const MAYA = '22222222-2222-4222-8222-222222222222'
const JORDAN = '33333333-3333-4333-8333-333333333333'
const SAM = '44444444-4444-4444-8444-444444444444'
const PRIYA = '55555555-5555-4555-8555-555555555555'

const OSTERIA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
const LANTERN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
const COAL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'
const DAYLILY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'
const HARBOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5'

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

const REC_CRAB = 'cccccccc-cccc-4ccc-8ccc-cccccccccc01'
const REC_CHICKEN = 'cccccccc-cccc-4ccc-8ccc-cccccccccc02'
const REC_RICE = 'cccccccc-cccc-4ccc-8ccc-cccccccccc03'

const WANT_CRAB = 'dddddddd-dddd-4ddd-8ddd-dddddddddd01'
const WANT_CUCUMBER = 'dddddddd-dddd-4ddd-8ddd-dddddddddd02'

export const DEMO_EDDIE_ID = EDDIE

export function createSeed(): DemoState {
  const users: DemoUser[] = [
    user(EDDIE, 'eddie@demo.local', 'Eddie', 'eddie', '#9E3F22', 40),
    user(MAYA, 'maya@demo.local', 'Maya Chen', 'maya', '#2C5A38', 50),
    user(JORDAN, 'jordan@demo.local', 'Jordan Hale', 'jordan', '#2C4564', 48),
    user(SAM, 'sam@demo.local', 'Sam Okonkwo', 'sam', '#A85A12', 36),
    user(PRIYA, 'priya@demo.local', 'Priya Shah', 'priya', '#593E66', 4),
  ]

  const restaurants: Restaurant[] = [
    place(OSTERIA, EDDIE, 'Osteria Mare', 'Italian', 'North Beach', 'Ask for the counter if there are two of you. They will tell you what to skip.', 30, 6),
    place(LANTERN, MAYA, 'Lantern Room', 'Thai', 'Mission', 'No reservations. Put your name in and walk to the park.', 20, 2),
    place(COAL, EDDIE, 'Little Coal', 'Pizza', 'West Village', 'Cash only. They turn the oven down after 9.', 40, 15),
    place(DAYLILY, MAYA, 'Daylily', 'Taiwanese', 'Outer Sunset', 'The fermented chili is no joke. Maya can handle it.', 25, 8),
    place(HARBOR, SAM, 'Harbor & Rye', 'Seafood', 'Embarcadero', 'Sit outside if the wind is down. Oysters change daily.', 18, 4),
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
  ]

  const friendships: Friendship[] = [
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01', EDDIE, MAYA, 'accepted', 45),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02', JORDAN, EDDIE, 'accepted', 42),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03', EDDIE, SAM, 'accepted', 30),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee04', MAYA, JORDAN, 'accepted', 28),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee05', SAM, MAYA, 'accepted', 22),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee06', JORDAN, SAM, 'accepted', 16),
    bond('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee07', PRIYA, EDDIE, 'pending', 1),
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

  return {
    users,
    sessionUserId: EDDIE,
    restaurants,
    dishes,
    friendships,
    recommendations,
    wantToTry,
  }
}

function user(id: string, email: string, displayName: string, handle: string, avatarColor: string, daysAgo: number): DemoUser {
  return {
    id,
    email,
    password: 'demo',
    displayName,
    handle,
    avatarColor,
    createdAt: daysAgoTimestamp(daysAgo),
  }
}

function place(
  id: string,
  createdBy: string,
  name: string,
  cuisine: string,
  neighborhood: string,
  notes: string,
  createdDaysAgo: number,
  updatedDaysAgo: number,
): Restaurant {
  return {
    id,
    createdBy,
    name,
    cuisine,
    neighborhood,
    notes,
    createdAt: daysAgoTimestamp(createdDaysAgo),
    updatedAt: daysAgoTimestamp(updatedDaysAgo),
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
