import { useSearchParams, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { messageFrom } from '../lib/errors'
import { cx, formatDate, restaurantWhere } from '../lib/format'
import { isOnWantList } from '../lib/search'
import { usePageTitle } from '../lib/usePageTitle'
import type { Recommendation } from '../types'
import { Avatar } from '../components/Avatar'
import { PersonName } from '../components/RankBadge'
import { EmptyState } from '../components/ui'
import { DiscoverPanel } from './DiscoverPanel'

type Tab = 'discover' | 'inbox' | 'sent' | 'want'

function parseTab(value: string | null): Tab {
  if (value === 'discover' || value === 'sent' || value === 'want') return value
  return 'inbox'
}

export function RecommendationsPage() {
  const { user } = useAuth()
  const data = useData()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const tab = parseTab(params.get('tab'))
  usePageTitle('Recommendations')

  if (!user) return null
  if (!data.loaded) return <p className="text-muted">Loading your notebook…</p>

  const inbox = data.recommendations.filter((item) => item.toUserId === user.id)
  const sent = data.recommendations.filter((item) => item.fromUserId === user.id)

  function selectTab(next: Tab) {
    const updated = new URLSearchParams(params)
    updated.set('tab', next)
    setParams(updated, { replace: true })
  }

  return (
    <div className="space-y-5">
      <div>
        <h1>Recommendations</h1>
        <p className="mt-1 text-sm text-muted">What to order, from people who already did.</p>
      </div>
      <div className="grid grid-cols-2 gap-2 rounded-3xl bg-white p-1 sm:grid-cols-4 sm:rounded-full" role="tablist" aria-label="Recommendation lists">
        <TabButton selected={tab === 'discover'} onClick={() => selectTab('discover')} label="Discover" testId="discover-tab" />
        <TabButton selected={tab === 'inbox'} onClick={() => selectTab('inbox')} label="For you" count={inbox.length} />
        <TabButton selected={tab === 'sent'} onClick={() => selectTab('sent')} label="Sent" count={sent.length} />
        <TabButton selected={tab === 'want'} onClick={() => selectTab('want')} label="Want to try" count={data.wantToTry.length} />
      </div>

      {tab === 'discover' ? <DiscoverPanel /> : null}

      {tab === 'inbox' ? (
        inbox.length === 0 ? (
          <EmptyState title="Nothing waiting." body="When a friend tells you what to order, it shows up here." />
        ) : (
          <div className="space-y-3">
            {inbox.map((item) => (
              <RecommendationCard
                key={item.id}
                item={item}
                person={item.fromUser}
                lead="thinks you’ll love"
                saved={isOnWantList(data.wantToTry, { ...item, id: item.id })}
                onSave={() => {
                  void data
                    .saveWantToTry({
                      restaurantId: item.restaurantId,
                      dishName: item.dishName,
                      note: item.note,
                      recommendationId: item.id,
                    })
                    .then(() => toast('Saved to Want to Try'))
                    .catch((error: unknown) => toast(messageFrom(error)))
                }}
                onDismiss={() => {
                  void data
                    .dismissRecommendation(item.id)
                    .then(() => toast('Recommendation removed'))
                    .catch((error: unknown) => toast(messageFrom(error)))
                }}
                dismissLabel="Dismiss"
              />
            ))}
          </div>
        )
      ) : null}

      {tab === 'sent' ? (
        sent.length === 0 ? (
          <EmptyState title="You haven’t sent one yet." body="Open a restaurant and recommend the dish you’d actually order again." />
        ) : (
          <div className="space-y-3">
            {sent.map((item) => (
              <RecommendationCard
                key={item.id}
                item={item}
                person={item.toUser}
                lead="you told"
                onDismiss={() => {
                  void data
                    .dismissRecommendation(item.id)
                    .then(() => toast('Recommendation removed'))
                    .catch((error: unknown) => toast(messageFrom(error)))
                }}
                dismissLabel="Unsend"
              />
            ))}
          </div>
        )
      ) : null}

      {tab === 'want' ? (
        data.wantToTry.length === 0 ? (
          <EmptyState title="Your list is empty." body="Save a recommendation, or jot a dish you keep meaning to order." />
        ) : (
          <div className="space-y-3">
            {data.wantToTry.map((item) => (
              <article key={item.id} className="card px-4 py-4">
                <h3 className="text-lg">{item.dishName}</h3>
                <p className="mt-1 text-sm text-muted">
                  {item.restaurant ? (
                    <Link to={`/restaurants/${item.restaurantId}`} className="font-medium text-ember">
                      {item.restaurant.name}
                    </Link>
                  ) : (
                    'Place removed'
                  )}
                  {item.restaurant && restaurantWhere(item.restaurant) ? ` · ${restaurantWhere(item.restaurant)}` : ''}
                </p>
                {item.note ? <p className="mt-3 text-sm leading-relaxed">{item.note}</p> : null}
                <button
                  type="button"
                  className="btn-ghost mt-2 px-0 text-clay"
                  onClick={() => {
                    void data
                      .removeWantToTry(item.id)
                      .then(() => toast('Removed from Want to Try'))
                      .catch((error: unknown) => toast(messageFrom(error)))
                  }}
                >
                  Remove
                </button>
              </article>
            ))}
          </div>
        )
      ) : null}
    </div>
  )
}

function TabButton({
  selected,
  onClick,
  label,
  count = 0,
  testId,
}: {
  selected: boolean
  onClick: () => void
  label: string
  count?: number
  testId?: string
}) {
  return (
    <button
      type="button"
      role="tab"
      data-testid={testId}
      aria-selected={selected}
      onClick={onClick}
      className={cx('min-h-11 rounded-full px-2 text-sm font-semibold', selected ? 'bg-ember text-white' : 'text-ink')}
    >
      {label}
      {count > 0 ? ` ${count}` : ''}
    </button>
  )
}

function RecommendationCard({
  item,
  person,
  lead,
  saved = false,
  onSave,
  onDismiss,
  dismissLabel,
}: {
  item: Recommendation
  person: Recommendation['fromUser']
  lead: string
  saved?: boolean
  onSave?: () => void
  onDismiss: () => void
  dismissLabel: string
}) {
  const who = person?.displayName ?? 'A friend'
  return (
    <article className="card px-4 py-4" data-testid="rec-card">
      <div className="flex items-center gap-2 text-sm text-muted">
        {person ? <Avatar name={person.displayName} color={person.avatarColor} src={person.avatarUrl} size="sm" /> : null}
        <span>
          {lead === 'you told' ? (
            <>
              To <span className="font-semibold text-ink">{who}</span>
            </>
          ) : (
            <>
              <PersonName name={who} rank={person?.rank} className="text-ink" /> {lead}
            </>
          )}
          {' · '}
          {formatDate(item.createdAt)}
        </span>
      </div>
      <h3 className="mt-3 text-xl">{item.dishName}</h3>
      <p className="mt-1 text-sm text-muted">
        {item.restaurant ? (
          <Link to={`/restaurants/${item.restaurantId}`} className="font-medium text-ember">
            {item.restaurant.name}
          </Link>
        ) : (
          'Place removed'
        )}
        {item.restaurant?.cuisine ? ` · ${item.restaurant.cuisine}` : ''}
        {item.restaurant && restaurantWhere(item.restaurant) ? ` · ${restaurantWhere(item.restaurant)}` : ''}
      </p>
      {item.note ? <p className="mt-3 text-sm leading-relaxed">“{item.note}”</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {onSave ? (
          <button type="button" className="btn-primary" onClick={onSave} disabled={saved}>
            {saved ? 'On your Want to Try list' : 'Save to Want to Try'}
          </button>
        ) : null}
        <button type="button" className="btn-secondary" onClick={onDismiss}>
          {dismissLabel}
        </button>
      </div>
    </article>
  )
}
