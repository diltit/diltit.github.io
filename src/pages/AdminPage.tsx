import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ConfirmModal, Modal } from '../components/Modal'
import { EmptyState, Field, FormError } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { api } from '../lib/api'
import { messageFrom } from '../lib/errors'
import { formatCityState, formatDate } from '../lib/format'
import { usePageTitle } from '../lib/usePageTitle'
import type { AdminDashboard, AdminGroupRow } from '../types'

export function AdminPage() {
  const { user } = useAuth()
  const data = useData()
  const toast = useToast()
  const [dashboard, setDashboard] = useState<AdminDashboard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [rename, setRename] = useState<AdminGroupRow | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renameError, setRenameError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [confirm, setConfirm] = useState<{ title: string; body: string; confirmLabel: string; run: () => Promise<void> } | null>(null)
  usePageTitle('Admin')

  async function load() {
    setLoading(true)
    setError(null)
    try {
      setDashboard(await api.getAdminDashboard())
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (user?.isAdmin) void load()
  }, [user?.isAdmin])

  if (!user) return null
  if (!user.isAdmin) {
    return (
      <EmptyState
        title="That page is for site admins."
        body="You’re signed in, but this account cannot open the admin dashboard."
        action={
          <Link to="/" className="btn-primary">
            Back home
          </Link>
        }
      />
    )
  }

  async function run(action: () => Promise<void>, success: string) {
    try {
      await action()
      await data.refresh()
      await load()
      toast(success)
    } catch (caught) {
      const message = messageFrom(caught)
      setError(message)
      throw caught instanceof Error ? caught : new Error(message)
    }
  }

  return (
    <div className="space-y-8" data-testid="admin-page">
      <div>
        <h1>Admin</h1>
        <p className="mt-1 text-sm text-muted">Site totals, recent signups, and group moderation.</p>
      </div>

      {loading ? <p className="text-muted">Loading the dashboard…</p> : null}
      <FormError message={error} />

      {dashboard ? (
        <>
          <section className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="admin-kpis">
            <Kpi label="Users" value={dashboard.kpis.totalUsers} />
            <Kpi label="Active loggers" value={dashboard.kpis.activeLoggers} />
            <Kpi label="Restaurants" value={dashboard.kpis.totalRestaurants} />
            <Kpi label="Dishes logged" value={dashboard.kpis.totalDishes} />
            <Kpi label="Recommendations" value={dashboard.kpis.totalRecommendations} />
            <Kpi label="Active groups" value={dashboard.kpis.totalActiveGroups} />
          </section>

          <section className="space-y-3">
            <h2>Top cities</h2>
            {dashboard.topCities.length === 0 ? (
              <EmptyState title="No cities yet." body="City counts show up after restaurants are added." />
            ) : (
              dashboard.topCities.map((city) => (
                <article key={`${city.city}-${city.state}`} className="card flex items-center justify-between gap-3 px-4 py-3">
                  <p className="font-semibold">{formatCityState(city.city, city.state) || city.city}</p>
                  <p className="text-sm text-muted">
                    {city.restaurantCount} {city.restaurantCount === 1 ? 'place' : 'places'} · {city.dishCount}{' '}
                    {city.dishCount === 1 ? 'dish' : 'dishes'}
                  </p>
                </article>
              ))
            )}
          </section>

          <section className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-3">
              <h2>Loved restaurants</h2>
              {dashboard.topRestaurants.map((place) => (
                <Link key={place.id} to={`/restaurants/${place.id}`} className="card block px-4 py-3">
                  <p className="font-semibold">{place.name}</p>
                  <p className="text-sm text-muted">
                    {place.lovedCount} loved · {formatCityState(place.city, place.state) || 'No city yet'}
                  </p>
                </Link>
              ))}
            </div>
            <div className="space-y-3">
              <h2>Loved dishes</h2>
              {dashboard.topDishes.map((dish) => (
                <Link key={`${dish.restaurantId}-${dish.dishName}`} to={`/restaurants/${dish.restaurantId}`} className="card block px-4 py-3">
                  <p className="font-semibold">{dish.dishName}</p>
                  <p className="text-sm text-muted">
                    {dish.restaurantName} · {dish.lovedCount} loved
                  </p>
                </Link>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h2>Recent signups</h2>
            {dashboard.recentSignups.map((person) => (
              <article key={person.id} className="card flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="font-semibold">{person.displayName}</p>
                  <p className="text-sm text-muted">@{person.handle}</p>
                </div>
                <p className="text-sm text-muted">{formatDate(person.createdAt)}</p>
              </article>
            ))}
          </section>

          <section className="space-y-3" data-testid="admin-groups">
            <h2>Groups</h2>
            {dashboard.groups.map((group) => (
              <article key={group.id} className="card space-y-3 px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xl">{group.name}</h3>
                    <p className="mt-1 text-sm text-muted">
                      {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                      {group.pendingCount > 0 ? ` · ${group.pendingCount} pending` : ''}
                      {group.creatorName ? ` · ${group.creatorName}` : ''}
                      {` · ${formatDate(group.createdAt)}`}
                      {group.archivedAt ? ' · Archived' : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setRename(group)
                      setRenameValue(group.name)
                      setRenameError(null)
                    }}
                  >
                    Rename
                  </button>
                  {group.archivedAt ? (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() =>
                        setConfirm({
                          title: `Restore ${group.name}?`,
                          body: 'The group will show up in browse lists again.',
                          confirmLabel: 'Unarchive group',
                          run: () => run(() => api.manageAdminGroup(group.id, 'unarchive'), 'Group restored'),
                        })
                      }
                    >
                      Unarchive
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-secondary"
                      data-testid="admin-archive-group"
                      onClick={() =>
                        setConfirm({
                          title: `Archive ${group.name}?`,
                          body: 'Members keep the history, but the group leaves browse lists and the creation cap.',
                          confirmLabel: 'Archive group',
                          run: () => run(() => api.manageAdminGroup(group.id, 'archive'), 'Group archived'),
                        })
                      }
                    >
                      Archive
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-ghost text-clay"
                    onClick={() =>
                      setConfirm({
                        title: `Delete ${group.name}?`,
                        body: 'This removes the group, its members, and its recommendations.',
                        confirmLabel: 'Delete group',
                        run: () => run(() => api.manageAdminGroup(group.id, 'delete'), 'Group deleted'),
                      })
                    }
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </section>

          <section className="space-y-3" data-testid="admin-group-limits">
            <h2>Near the group limit</h2>
            {dashboard.groupLimitUsers.length === 0 ? (
              <p className="text-sm text-muted">No one is close to the 10-group cap.</p>
            ) : (
              dashboard.groupLimitUsers.map((person) => (
                <article key={person.id} className="card flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="font-semibold">{person.displayName}</p>
                    <p className="text-sm text-muted">@{person.handle}</p>
                  </div>
                  <p className="text-sm font-semibold text-ember">
                    {person.activeGroupCount} / 10 active groups
                  </p>
                </article>
              ))
            )}
          </section>
        </>
      ) : null}

      {rename ? (
        <Modal title="Rename group" onClose={() => setRename(null)}>
          <form
            className="sheet-form"
            onSubmit={(event) => {
              event.preventDefault()
              setRenaming(true)
              setRenameError(null)
              void run(() => api.manageAdminGroup(rename.id, 'rename', renameValue), 'Group renamed')
                .then(() => setRename(null))
                .catch((caught: unknown) => setRenameError(messageFrom(caught)))
                .finally(() => setRenaming(false))
            }}
          >
            <div className="sheet-body">
              <Field label="Name">
                <input className="field" value={renameValue} onChange={(event) => setRenameValue(event.target.value)} maxLength={60} />
              </Field>
              <FormError message={renameError} />
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn-secondary" onClick={() => setRename(null)} disabled={renaming}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={renaming}>
                {renaming ? 'Saving…' : 'Save name'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {confirm ? (
        <ConfirmModal title={confirm.title} body={confirm.body} confirmLabel={confirm.confirmLabel} onConfirm={confirm.run} onClose={() => setConfirm(null)} />
      ) : null}
    </div>
  )
}

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <article className="card px-3 py-4 text-center">
      <p className="font-serif text-3xl">{value}</p>
      <p className="mt-1 text-xs text-muted">{label}</p>
    </article>
  )
}
