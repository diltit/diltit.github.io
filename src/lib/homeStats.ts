import type { DishEntry } from '../types'

export function homeNotebookStats(dishes: DishEntry[], userId: string): { loved: number; must: number } {
  let loved = 0
  let must = 0
  for (const dish of dishes) {
    if (dish.userId !== userId) continue
    if (dish.verdict === 'loved') loved += 1
    if (dish.mustOrderAgain) must += 1
  }
  return { loved, must }
}
