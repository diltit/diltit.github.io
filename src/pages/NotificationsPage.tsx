import { Link } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { EmptyState } from '../components/ui'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { messageFrom } from '../lib/errors'
import { formatDate } from '../lib/format'
import { usePageTitle } from '../lib/usePageTitle'

export function NotificationsPage() {
  const data = useData()
  const toast = useToast()
  usePageTitle('Notifications')

  if (!data.loaded) return <p className="text-muted">Loading your notebook…</p>

  const unread = data.notifications.filter((item) => !item.readAt).length

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1>Notifications</h1>
          <p className="mt-1 text-sm text-muted">Tried recommendations, thank-yous, rank-ups, and friend news.</p>
        </div>
        {unread > 0 ? (
          <button
            type="button"
            className="btn-secondary"
            data-testid="mark-all-read"
            onClick={() => {
              void data
                .markAllNotificationsRead()
                .then(() => toast('All caught up'))
                .catch((error: unknown) => toast(messageFrom(error)))
            }}
          >
            Mark all read
          </button>
        ) : null}
      </div>
      {data.notifications.length === 0 ? (
        <EmptyState title="Nothing new." body="When a friend tries your recommendation or thanks you, it shows up here." />
      ) : (
        <div className="space-y-3">
          {data.notifications.map((item) => (
            <article
              key={item.id}
              className={`card flex items-start gap-3 px-4 py-3 ${item.readAt ? '' : 'border-ember/40'}`}
              data-testid="notification-row"
            >
              {item.actor ? (
                <Avatar name={item.actor.displayName} color={item.actor.avatarColor} src={item.actor.avatarUrl} />
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{item.title}</p>
                {item.body ? <p className="mt-1 text-sm text-muted">{item.body}</p> : null}
                <p className="mt-1 text-xs text-muted">{formatDate(item.createdAt)}</p>
              </div>
              {!item.readAt ? (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    void data.markNotificationRead(item.id).catch((error: unknown) => toast(messageFrom(error)))
                  }}
                >
                  Mark read
                </button>
              ) : null}
            </article>
          ))}
        </div>
      )}
      <Link to="/" className="text-sm font-semibold text-ember">
        Back home
      </Link>
    </div>
  )
}
