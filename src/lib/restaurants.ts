export function normalizePlacePart(value: string): string {
  return value.trim().toLowerCase()
}

export function sameRestaurantPlace(
  left: { name: string; city: string; state: string },
  right: { name: string; city: string; state: string },
): boolean {
  return (
    normalizePlacePart(left.name) === normalizePlacePart(right.name) &&
    normalizePlacePart(left.city) === normalizePlacePart(right.city) &&
    normalizePlacePart(left.state) === normalizePlacePart(right.state)
  )
}

export function escapeIlike(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
}
