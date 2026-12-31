import type { FoodGroup } from '../types'

export const GROUP_CREATION_LIMIT = 10

export function normalizeGroupName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

export function isActiveGroup(group: Pick<FoodGroup, 'archivedAt'>): boolean {
  return !group.archivedAt
}

export function similarGroups(query: string, groups: FoodGroup[], limit = 5): FoodGroup[] {
  const needle = normalizeGroupName(query)
  if (needle.length < 2) return []
  return groups
    .filter((group) => isActiveGroup(group))
    .map((group) => ({ group, score: similarityScore(needle, normalizeGroupName(group.name)) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.group.name.localeCompare(b.group.name))
    .slice(0, limit)
    .map((item) => item.group)
}

function similarityScore(needle: string, haystack: string): number {
  if (!needle || !haystack) return 0
  if (haystack === needle) return 100
  if (haystack.startsWith(needle) || needle.startsWith(haystack)) return 80
  if (haystack.includes(needle) || needle.includes(haystack)) return 60
  const needleParts = needle.split(' ').filter(Boolean)
  const hayParts = new Set(haystack.split(' ').filter(Boolean))
  const overlap = needleParts.filter((part) => hayParts.has(part) || [...hayParts].some((item) => item.includes(part) || part.includes(item))).length
  if (overlap === 0) return 0
  return 20 + overlap * 10
}

export function activeGroupsCreatedBy(groups: FoodGroup[], userId: string): FoodGroup[] {
  return groups.filter((group) => group.createdBy === userId && isActiveGroup(group))
}
