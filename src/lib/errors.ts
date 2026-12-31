import { looksLikeStaleClientError, markStaleBuildHint } from './appVersion'

export class AppError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AppError'
  }
}

export function messageFrom(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message
  return 'Something went wrong. Please try again.'
}

export function friendlyError(error: { message?: string; code?: string }): string {
  const message = error.message?.trim() || 'Something went wrong. Please try again.'
  if (error.code === '23505' || /duplicate key/i.test(message)) {
    if (/handle/i.test(message)) return 'That @handle is already taken.'
    if (/want_to_try/i.test(message)) return 'That dish is already on your Want to Try list.'
    if (/friendship/i.test(message)) return 'There’s already a friend request between you.'
    if (/group_members/i.test(message)) return 'You’re already connected to that group.'
    if (/groups_active_name_normalized/i.test(message) || /groups/i.test(message)) {
      return 'A group with that name already exists. Request to join it instead of creating another.'
    }
    if (/restaurants_place_normalized/i.test(message)) {
      return 'That place is already on the list. Open it instead of adding it twice.'
    }
    return 'That’s already saved.'
  }
  if (/friendship parties cannot change/i.test(message)) return 'A friend request cannot be reassigned to someone else.'
  if (/Other people still have dishes/i.test(message)) {
    return 'Other people still have dishes, recommendations, or saved items at this place. You can edit it, but you cannot delete it.'
  }
  if (/at least one admin/i.test(message)) return 'A group needs at least one admin. Promote someone else first.'
  if (/at most \d+ active groups/i.test(message)) {
    return 'You can keep at most 10 active groups. Archive one before creating another.'
  }
  if (looksLikeStaleClientError(message)) {
    markStaleBuildHint()
    return 'This copy of the app looks out of date. Refresh the page to load the latest version.'
  }
  if (/Admin access cannot be changed/i.test(message)) return 'Admin access cannot be changed from the app.'
  if (/Only a site admin/i.test(message)) return 'Only a site admin can do that.'
  if (/Only a group admin can archive/i.test(message)) return 'Only a group admin can archive or restore this group.'
  if (/invalid login/i.test(message)) return 'That email and password didn’t match.'
  if (/email not confirmed/i.test(message)) return 'Confirm your email first, then sign in. The link is in your inbox.'
  if (/already registered/i.test(message)) return 'An account with that email already exists. Try signing in.'
  if (/database error saving new user/i.test(message)) {
    return 'Could not finish creating the account. That @handle may be taken, or supabase/schema.sql still needs to be run.'
  }
  if (/row-level security/i.test(message)) {
    return 'That action isn’t allowed. Make sure you’re signed in and that supabase/schema.sql has been run.'
  }
  if (/failed to fetch|network|load failed/i.test(message)) {
    return 'Could not reach Supabase. Check your connection and the project URL.'
  }
  if (/password/i.test(message) && /at least|6/i.test(message)) return 'Use at least 6 characters for the password.'
  return message
}
