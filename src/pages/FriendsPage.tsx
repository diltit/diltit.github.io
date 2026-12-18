import { useState } from 'react'
import { Avatar } from '../components/Avatar'
import { ConfirmModal } from '../components/Modal'
import { EmptyState, Field, FormError } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { demoMode } from '../lib/config'
import { messageFrom } from '../lib/errors'
import { normalizeHandle } from '../lib/format'
import { usePageTitle } from '../lib/usePageTitle'

export function FriendsPage() {
  const { user } = useAuth()
  const data = useData()
  const toast = useToast()
  const [handle, setHandle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<{ title: string; body: string; confirmLabel: string; run: () => Promise<void> } | null>(null)
  usePageTitle('Friends')

  if (!user) return null
  if (!data.loaded) return <p className="text-muted">Loading your notebook…</p>

  return (
    <div className="space-y-8">
      <div>
        <h1>Friends</h1>
        <p className="mt-1 text-sm text-muted">Connect by @handle. Once they accept, you can see each other’s dishes.</p>
      </div>

      <form
        className="card space-y-3 p-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const cleaned = normalizeHandle(handle)
          setSaving(true)
          setError(null)
          void data
            .sendFriendRequest(cleaned)
            .then(() => {
              setHandle('')
              toast(`Request sent to @${cleaned}`)
            })
            .catch((caught: unknown) => setError(messageFrom(caught)))
            .finally(() => setSaving(false))
        }}
      >
        <Field label="Add by handle" hint={demoMode ? 'In Demo Mode, try @maya, @jordan, or @sam.' : 'Their handle is the name under their profile.'}>
          <input
            className="field"
            value={handle}
            onChange={(event) => setHandle(event.target.value)}
            placeholder="@maya"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
        </Field>
        <FormError message={error} />
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? 'Sending…' : 'Send request'}
        </button>
      </form>

      {data.incomingRequests.length > 0 ? (
        <section className="space-y-3">
          <h2>Waiting on you</h2>
          {data.incomingRequests.map((request) => {
            const person = request.requester
            const name = person?.displayName ?? 'Someone'
            return (
              <article key={request.id} className="card flex flex-wrap items-center gap-3 px-4 py-3">
                {person ? <Avatar name={person.displayName} color={person.avatarColor} /> : null}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{name}</p>
                  {person ? <p className="text-sm text-muted">@{person.handle}</p> : null}
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    void data
                      .acceptFriendRequest(request.id)
                      .then(() => toast(`You and ${name} are friends`))
                      .catch((caught: unknown) => toast(messageFrom(caught)))
                  }}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() =>
                    setConfirm({
                      title: `Decline ${name}?`,
                      body: 'They can send another request later.',
                      confirmLabel: 'Decline',
                      run: () => data.removeFriendship(request.id),
                    })
                  }
                >
                  Decline
                </button>
              </article>
            )
          })}
        </section>
      ) : null}

      {data.outgoingRequests.length > 0 ? (
        <section className="space-y-3">
          <h2>Sent</h2>
          {data.outgoingRequests.map((request) => {
            const person = request.addressee
            const name = person?.displayName ?? 'Someone'
            return (
              <article key={request.id} className="card flex items-center gap-3 px-4 py-3">
                {person ? <Avatar name={person.displayName} color={person.avatarColor} /> : null}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{name}</p>
                  <p className="text-sm text-muted">{person ? `@${person.handle} · ` : ''}Waiting for them</p>
                </div>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() =>
                    setConfirm({
                      title: `Cancel your request to ${name}?`,
                      body: 'You can send it again later.',
                      confirmLabel: 'Cancel request',
                      run: () => data.removeFriendship(request.id),
                    })
                  }
                >
                  Cancel
                </button>
              </article>
            )
          })}
        </section>
      ) : null}

      <section className="space-y-3">
        <h2>Your friends</h2>
        {data.friends.length === 0 ? (
          <EmptyState title="No friends yet." body="Add someone with their @handle to see what they’re ordering." />
        ) : (
          data.friends.map((friend) => (
            <article key={friend.id} className="card flex items-center gap-3 px-4 py-3">
              <Avatar name={friend.displayName} color={friend.avatarColor} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{friend.displayName}</p>
                <p className="text-sm text-muted">@{friend.handle}</p>
              </div>
              <button
                type="button"
                className="btn-ghost text-clay"
                onClick={() => {
                  const friendship = data.friendships.find(
                    (item) =>
                      item.status === 'accepted' &&
                      ((item.requesterId === user.id && item.addresseeId === friend.id) ||
                        (item.addresseeId === user.id && item.requesterId === friend.id)),
                  )
                  if (!friendship) return
                  setConfirm({
                    title: `Remove ${friend.displayName}?`,
                    body: 'You’ll stop seeing each other’s dishes and can’t recommend to each other until you connect again.',
                    confirmLabel: 'Remove friend',
                    run: () => data.removeFriendship(friendship.id),
                  })
                }}
              >
                Remove
              </button>
            </article>
          ))
        )}
      </section>

      {confirm ? (
        <ConfirmModal
          title={confirm.title}
          body={confirm.body}
          confirmLabel={confirm.confirmLabel}
          onConfirm={confirm.run}
          onClose={() => setConfirm(null)}
        />
      ) : null}
    </div>
  )
}
