import { AppError } from './errors'
import { normalizeHandle, todayISODate } from './format'
import type { Category, DishInput, GroupInput, GroupRecommendationInput, ProfileInput, RecommendationInput, RestaurantInput, SignUpInput, Verdict, WantToTryInput } from '../types'

const categories = new Set<Category>(['appetizer', 'main', 'side', 'dessert', 'drink'])
const verdicts = new Set<Verdict>(['loved', 'liked', 'skip'])

function requireText(value: string, label: string, max: number): string {
  const trimmed = value.trim()
  if (!trimmed) throw new AppError(`Add a ${label}.`)
  if (trimmed.length > max) throw new AppError(`Keep the ${label} under ${max} characters.`)
  return trimmed
}

function optionalText(value: string, label: string, max: number): string {
  const trimmed = value.trim()
  if (trimmed.length > max) throw new AppError(`Keep the ${label} under ${max} characters.`)
  return trimmed
}

function cleanState(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length > 40) throw new AppError('Keep the state under 40 characters.')
  if (/^[A-Za-z]{2}$/.test(trimmed)) return trimmed.toUpperCase()
  return trimmed
}

export function validateRestaurant(input: RestaurantInput): RestaurantInput {
  const latitude = cleanCoord(input.latitude, 'latitude', -90, 90)
  const longitude = cleanCoord(input.longitude, 'longitude', -180, 180)
  if ((latitude === null) !== (longitude === null)) {
    throw new AppError('Save both a latitude and a longitude, or leave both blank.')
  }
  return {
    name: requireText(input.name, 'restaurant name', 80),
    cuisine: optionalText(input.cuisine, 'cuisine', 40),
    city: optionalText(input.city, 'city', 80),
    state: cleanState(input.state),
    notes: optionalText(input.notes, 'notes', 500),
    latitude,
    longitude,
  }
}

function cleanCoord(value: number | null | undefined, label: string, min: number, max: number): number | null {
  if (value === null || value === undefined) return null
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new AppError(`That ${label} is out of range.`)
  }
  return value
}

export function validateGroup(input: GroupInput): GroupInput {
  return {
    name: requireText(input.name, 'group name', 60),
    description: optionalText(input.description, 'description', 280),
    city: optionalText(input.city, 'city', 80),
    state: cleanState(input.state),
  }
}

export function validateGroupRecommendation(
  input: GroupRecommendationInput,
): Required<Pick<GroupRecommendationInput, 'dishEntryId'>> & Omit<GroupRecommendationInput, 'dishEntryId'> {
  if (!input.groupId) throw new AppError('Pick a group first.')
  if (!input.restaurantId) throw new AppError('Pick a restaurant first.')
  return {
    groupId: input.groupId,
    restaurantId: input.restaurantId,
    dishName: requireText(input.dishName, 'dish name', 80),
    note: optionalText(input.note, 'note', 280),
    dishEntryId: input.dishEntryId ?? null,
  }
}

export function validateDish(input: DishInput): DishInput {
  if (!input.restaurantId) throw new AppError('Pick a restaurant first.')
  if (!categories.has(input.category)) throw new AppError('Pick a category.')
  if (!verdicts.has(input.verdict)) throw new AppError('Pick a verdict — loved it, liked it, or skip it.')
  if (input.rating !== null && (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5)) {
    throw new AppError('Rating should be from 1 to 5, or left blank.')
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.triedAt)) throw new AppError('Pick the date you tried it.')
  if (input.triedAt > todayISODate()) throw new AppError('That date is still in the future.')
  return {
    restaurantId: input.restaurantId,
    dishName: requireText(input.dishName, 'dish name', 80),
    category: input.category,
    verdict: input.verdict,
    rating: input.rating,
    mustOrderAgain: Boolean(input.mustOrderAgain),
    notes: optionalText(input.notes, 'notes', 500),
    triedAt: input.triedAt,
  }
}

export function validateRecommendation(input: RecommendationInput): Required<Pick<RecommendationInput, 'dishEntryId'>> & Omit<RecommendationInput, 'dishEntryId'> {
  if (!input.toUserId) throw new AppError('Pick a friend to recommend this to.')
  if (!input.restaurantId) throw new AppError('Pick a restaurant first.')
  return {
    toUserId: input.toUserId,
    restaurantId: input.restaurantId,
    dishName: requireText(input.dishName, 'dish name', 80),
    note: optionalText(input.note, 'note', 280),
    dishEntryId: input.dishEntryId ?? null,
  }
}

export function validateWantToTry(input: WantToTryInput): WantToTryInput {
  if (!input.restaurantId) throw new AppError('Pick a restaurant first.')
  return {
    restaurantId: input.restaurantId,
    dishName: requireText(input.dishName, 'dish name', 80),
    note: optionalText(input.note, 'note', 280),
    recommendationId: input.recommendationId ?? null,
  }
}

export function validateProfile(input: ProfileInput): ProfileInput {
  const displayName = requireText(input.displayName, 'name', 40)
  const handle = normalizeHandle(input.handle)
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) {
    throw new AppError('Handles are 3–20 characters: letters, numbers, and underscores.')
  }
  if (!/^#[0-9A-Fa-f]{6}$/.test(input.avatarColor)) throw new AppError('Pick a profile color.')
  return { displayName, handle, avatarColor: input.avatarColor }
}

export function validateEmail(email: string): string {
  const clean = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new AppError('Enter a valid email address.')
  return clean
}

export function validatePassword(password: string): string {
  if (password.length < 6) throw new AppError('Use at least 6 characters for the password.')
  if (password.length > 72) throw new AppError('That password is too long.')
  return password
}

export function validateSignUp(input: SignUpInput): { email: string; displayName: string; handle: string } {
  const email = validateEmail(input.email)
  validatePassword(input.password)
  const profile = validateProfile({
    displayName: input.displayName,
    handle: input.handle,
    avatarColor: '#9E3F22',
  })
  return { email, displayName: profile.displayName, handle: profile.handle }
}
