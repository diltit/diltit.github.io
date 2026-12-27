import type { DishEntry } from '../types'

export function indexDishesByRestaurant(dishes: DishEntry[]): Map<string, DishEntry[]> {
  const index = new Map<string, DishEntry[]>()
  for (const dish of dishes) {
    const list = index.get(dish.restaurantId)
    if (list) list.push(dish)
    else index.set(dish.restaurantId, [dish])
  }
  return index
}
