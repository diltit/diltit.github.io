import { Star } from 'lucide-react'
import { Link } from 'react-router-dom'
import { categoryLabel } from '../lib/constants'
import { formatDate } from '../lib/format'
import type { DishEntry } from '../types'
import { VerdictBadge } from './VerdictBadge'

export function DishCard({
  dish,
  showRestaurant = false,
  showAuthor = false,
  saved = false,
  onEdit,
  onDelete,
  onRecommend,
  onSave,
  onThank,
}: {
  dish: DishEntry
  showRestaurant?: boolean
  showAuthor?: boolean
  saved?: boolean
  onEdit?: () => void
  onDelete?: () => void
  onRecommend?: () => void
  onSave?: () => void
  onThank?: () => void
}) {
  return (
    <article className="card px-4 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg leading-snug">{dish.dishName}</h3>
          <p className="mt-1 text-sm text-muted">
            {categoryLabel(dish.category)}
            {showAuthor && dish.author ? ` · ${dish.author.displayName}` : ''}
            {` · ${formatDate(dish.triedAt)}`}
          </p>
          {showRestaurant && dish.restaurant ? (
            <Link to={`/restaurants/${dish.restaurantId}`} className="mt-1 inline-block text-sm font-medium text-ember">
              {dish.restaurant.name}
            </Link>
          ) : null}
        </div>
        <VerdictBadge verdict={dish.verdict} />
      </div>
      {dish.rating || dish.mustOrderAgain ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {dish.rating ? <Stars rating={dish.rating} /> : null}
          {dish.mustOrderAgain ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-goldSoft px-2.5 py-1 text-xs font-semibold text-gold">
              <Star size={12} fill="currentColor" /> Must order
            </span>
          ) : null}
        </div>
      ) : null}
      {dish.notes ? <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-ink/90">{dish.notes}</p> : null}
      {dish.recommender && !dish.thankedAt && onThank ? (
        <p className="mt-3 text-sm text-muted">
          {dish.recommender.displayName} recommended this.
        </p>
      ) : null}
      {onEdit || onDelete || onRecommend || onSave || onThank ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {onThank ? (
            <button type="button" className="btn-primary" data-testid="dish-thank-you" onClick={onThank}>
              Thank you
            </button>
          ) : null}
          {onRecommend ? (
            <button type="button" className="btn-secondary" onClick={onRecommend}>
              Recommend
            </button>
          ) : null}
          {onSave ? (
            <button type="button" className="btn-secondary" onClick={onSave} disabled={saved}>
              {saved ? 'Saved to try' : 'Want to try'}
            </button>
          ) : null}
          {onEdit ? (
            <button type="button" className="btn-ghost" onClick={onEdit}>
              Edit
            </button>
          ) : null}
          {onDelete ? (
            <button type="button" className="btn-ghost text-clay" onClick={onDelete}>
              Delete
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex" aria-label={`Rated ${rating} out of 5`}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star key={index} size={15} className={index < rating ? 'text-gold' : 'text-line'} fill={index < rating ? 'currentColor' : 'none'} />
      ))}
    </span>
  )
}
