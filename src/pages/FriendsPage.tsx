import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { InviteShareCard } from '../components/InviteShareCard'
import { PersonName } from '../components/RankBadge'
import { ConfirmModal, Modal } from '../components/Modal'
import { EmptyState, Field, FormError, StatusBadge } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { US_STATES } from '../lib/constants'
import { demoMode } from '../lib/config'
import { messageFrom } from '../lib/errors'
import { formatCityState, normalizeHandle } from '../lib/format'
import { GROUP_CREATION_LIMIT, activeGroupsCreatedBy, isActiveGroup, similarGroups } from '../lib/groups'
import { api } from '../lib/api'
import { usePageTitle } from '../lib/usePageTitle'
import type { ExplorerStanding, FriendSuggestion, GroupInput } from '../types'

export function FriendsPage() {
  const { user } = useAuth()
  const data = useData()
  const toast = useToast()
  const [handle, setHandle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<{ title: string; body: string; confirmLabel: string; run: () => Promise<void> } | null>(null)
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'groups' ? 'groups' : 'friends'
  usePageTitle(tab === 'groups' ? 'Groups' : 'Friends')

  if (!user) return null
  if (!data.loaded) return <p className="text-muted">Loading your notebook…</p>

  return (
    <div className="space-y-8">
      <div>
        <h1>Friends</h1>
        <p className="mt-1 text-sm text-muted">
          {tab === 'groups'
            ? 'Join a group of people who eat the way you do, then see what they love in the city you’re visiting.'
            : 'Share your invite link, add someone by @handle, or connect with people your friends already know.'}
        </p>
      </div>

      <div className="grid grid-cols-2 rounded-full bg-white p-1" role="tablist" aria-label="Friends sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'friends'}
          className={cxTab(tab === 'friends')}
          onClick={() => setParams({})}
        >
          Friends
        </button>
        <button
          type="button"
          role="tab"
          data-testid="groups-tab"
          aria-selected={tab === 'groups'}
          className={cxTab(tab === 'groups')}
          onClick={() => setParams({ tab: 'groups' })}
        >
          Groups
          {data.adminJoinRequests.length > 0 ? ` · ${data.adminJoinRequests.length} request${data.adminJoinRequests.length === 1 ? '' : 's'}` : ''}
        </button>
      </div>

      {tab === 'groups' ? <GroupsPanel /> : null}
      {tab === 'friends' ? (
        <>

      <InviteShareCard />

      <FriendSuggestions />
      <MonthlyExplorers />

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
                {person ? <Avatar name={person.displayName} color={person.avatarColor} src={person.avatarUrl} /> : null}
                <div className="min-w-0 flex-1">
                  <PersonName name={name} rank={person?.rank} />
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
                {person ? <Avatar name={person.displayName} color={person.avatarColor} src={person.avatarUrl} /> : null}
                <div className="min-w-0 flex-1">
                  <PersonName name={name} rank={person?.rank} />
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
              <Avatar name={friend.displayName} color={friend.avatarColor} src={friend.avatarUrl} />
              <div className="min-w-0 flex-1">
                <PersonName name={friend.displayName} rank={friend.rank} />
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
        </>
      ) : null}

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

function MonthlyExplorers() {
  const [rows, setRows] = useState<ExplorerStanding[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api
      .listMonthlyExplorers()
      .then((next) => {
        if (!cancelled) setRows(next)
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(messageFrom(caught))
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (error) return <FormError message={error} />
  if (rows.length === 0) return null

  return (
    <section className="space-y-3" data-testid="monthly-explorers">
      <h2>This month’s explorers</h2>
      <p className="text-sm text-muted">Friends who logged a dish at a new restaurant this month.</p>
      {rows.map((person, index) => (
        <article key={person.userId} className="card flex items-center gap-3 px-4 py-3">
          <span className="w-6 text-sm font-semibold text-muted">{index + 1}</span>
          <Avatar name={person.displayName} color={person.avatarColor} src={person.avatarUrl} />
          <div className="min-w-0 flex-1">
            <PersonName name={person.displayName} rank={person.rank} />
            <p className="text-sm text-muted">@{person.handle}</p>
          </div>
          <p className="text-sm font-semibold">
            {person.newSpots} {person.newSpots === 1 ? 'spot' : 'spots'}
          </p>
        </article>
      ))}
    </section>
  )
}

function FriendSuggestions() {
  const data = useData()
  const toast = useToast()
  const [suggestions, setSuggestions] = useState<FriendSuggestion[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api
      .listFriendSuggestions()
      .then((rows) => {
        if (!cancelled) setSuggestions(rows)
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(messageFrom(caught))
      })
    return () => {
      cancelled = true
    }
  }, [data.friendships])

  if (error) return <FormError message={error} />
  if (suggestions.length === 0) return null

  return (
    <section className="space-y-3" data-testid="people-you-may-know">
      <h2>People you may know</h2>
      <p className="text-sm text-muted">Friends of your friends, ranked by how many people you both know.</p>
      {suggestions.map((person) => (
        <article key={person.id} className="card flex flex-wrap items-center gap-3 px-4 py-3">
          <Avatar name={person.displayName} color={person.avatarColor} src={person.avatarUrl} />
          <div className="min-w-0 flex-1">
            <PersonName name={person.displayName} rank={person.rank} />
            <p className="text-sm text-muted">
              @{person.handle} · {person.mutualCount} {person.mutualCount === 1 ? 'friend' : 'friends'} in common
            </p>
          </div>
          <button
            type="button"
            className="btn-primary"
            data-testid={`suggest-add-${person.handle}`}
            disabled={busyId === person.id}
            onClick={() => {
              setBusyId(person.id)
              void data
                .sendFriendRequestToUser(person.id)
                .then(() => {
                  setSuggestions((current) => current.filter((item) => item.id !== person.id))
                  toast(`Request sent to @${person.handle}`)
                })
                .catch((caught: unknown) => toast(messageFrom(caught)))
                .finally(() => setBusyId(null))
            }}
          >
            Add friend
          </button>
          <button
            type="button"
            className="btn-ghost"
            data-testid={`suggest-dismiss-${person.handle}`}
            disabled={busyId === person.id}
            onClick={() => {
              setBusyId(person.id)
              void api
                .dismissFriendSuggestion(person.id)
                .then(() => setSuggestions((current) => current.filter((item) => item.id !== person.id)))
                .catch((caught: unknown) => toast(messageFrom(caught)))
                .finally(() => setBusyId(null))
            }}
          >
            Dismiss
          </button>
        </article>
      ))}
    </section>
  )
}

function cxTab(active: boolean): string {
  return active ? 'min-h-11 rounded-full bg-ember text-sm font-semibold text-white' : 'min-h-11 rounded-full text-sm font-semibold'
}

function GroupsPanel() {
  const { user } = useAuth()
  const data = useData()
  const toast = useToast()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [city, setCity] = useState('')
  const [stateCode, setStateCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const needle = query.trim().toLowerCase()
  const createdCount = user ? activeGroupsCreatedBy(data.groups, user.id).length : 0
  const remaining = Math.max(0, GROUP_CREATION_LIMIT - createdCount)
  const atLimit = Boolean(user && !user.isAdmin && remaining === 0)
  const matches = similarGroups(name, data.groups)
  const groups = data.groups.filter((group) => {
    if (!isActiveGroup(group)) return false
    if (!needle) return true
    return `${group.name} ${group.description} ${formatCityState(group.city, group.state)} ${group.city} ${group.state}`
      .toLowerCase()
      .includes(needle)
  })

  async function onCreate(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    const input: GroupInput = { name, description, city, state: stateCode }
    try {
      const saved = await data.createGroup(input)
      toast('Group created')
      setCreating(false)
      navigate(`/friends/groups/${saved.id}`)
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor="group-search">
          Search groups
        </label>
        <input
          id="group-search"
          className="field"
          value={query}
          placeholder="Search groups, cities, states…"
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="button" className="btn-primary shrink-0" data-testid="create-group" onClick={() => setCreating(true)} disabled={atLimit}>
          Create a group
        </button>
      </div>
      {user ? (
        <p className="text-sm text-muted" data-testid="group-cap">
          {user.isAdmin
            ? 'Site admins can create more than 10 active groups.'
            : atLimit
              ? 'You already have 10 active groups. Archive one before creating another.'
              : `${remaining} of ${GROUP_CREATION_LIMIT} groups left to create.`}
        </p>
      ) : null}
      {groups.length === 0 ? (
        <EmptyState title="No groups match." body="Create one, or search for a city your friends already gather around." />
      ) : (
        groups.map((group) => {
          const membership = data.groupMembers.find((member) => member.groupId === group.id && member.userId === user?.id)
          const canSeeMembers = Boolean(
            user?.isAdmin || group.createdBy === user?.id || membership?.status === 'approved',
          )
          const count = data.groupMembers.filter((member) => member.groupId === group.id && member.status === 'approved').length
          const memberLabel = canSeeMembers ? `${count} ${count === 1 ? 'member' : 'members'}` : ''
          return (
            <Link key={group.id} to={`/friends/groups/${group.id}`} className="card block px-4 py-4" data-testid="group-card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="text-xl">{group.name}</h2>
                {membership ? <StatusBadge kind={badgeKind(membership)} /> : null}
              </div>
              {group.description ? <p className="mt-2 text-sm leading-relaxed text-muted">{group.description}</p> : null}
              <p className="mt-2 text-sm text-muted">
                {[formatCityState(group.city, group.state), memberLabel].filter(Boolean).join(' · ') || 'Open to see details'}
              </p>
            </Link>
          )
        })
      )}
      {creating ? (
        <Modal title="Create a group" onClose={() => setCreating(false)}>
          <form className="sheet-form" noValidate onSubmit={(event) => void onCreate(event)}>
            <div className="sheet-body">
              <Field label="Name">
                <input
                  className="field"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={60}
                  required
                  autoFocus
                  placeholder="Sunday Supper Club"
                  data-testid="group-name"
                />
              </Field>
              {matches.length > 0 ? (
                <div className="space-y-2 rounded-2xl bg-goldSoft px-3 py-3" data-testid="similar-groups">
                  <p className="text-sm font-semibold">Similar existing groups</p>
                  {matches.map((group) => {
                    const membership = data.groupMembers.find((member) => member.groupId === group.id && member.userId === user?.id)
                    return (
                      <div key={group.id} className="flex flex-wrap items-center justify-between gap-2">
                        <Link to={`/friends/groups/${group.id}`} className="font-medium text-ember">
                          {group.name}
                        </Link>
                        {!membership || membership.status === 'declined' ? (
                          <button
                            type="button"
                            className="btn-secondary"
                            data-testid="similar-request-join"
                            onClick={() => {
                              void data
                                .requestToJoin(group.id)
                                .then(() => toast('Request sent'))
                                .catch((caught: unknown) => setError(messageFrom(caught)))
                            }}
                          >
                            Request to Join
                          </button>
                        ) : (
                          <span className="text-xs font-semibold text-muted">
                            {membership.status === 'approved' ? 'Already a member' : 'Request pending'}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : null}
              <Field label="Description">
                <textarea className="field min-h-24 resize-y" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={280} placeholder="Who it’s for, and what you argue about." />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_7.5rem]">
                <Field label="Home city" hint="Optional. Helps people find a group for a trip.">
                  <input className="field" value={city} onChange={(event) => setCity(event.target.value)} maxLength={80} placeholder="Austin" />
                </Field>
                <Field label="State">
                  <select className="field" value={stateCode} onChange={(event) => setStateCode(event.target.value)}>
                    <option value="">—</option>
                    {US_STATES.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.code}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <FormError message={error} />
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn-secondary" onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={saving || atLimit}>
                {saving ? 'Creating…' : 'Create group'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  )
}

function badgeKind(member: { role: string; status: string }): 'admin' | 'member' | 'pending' | 'declined' {
  if (member.status === 'pending') return 'pending'
  if (member.status === 'declined') return 'declined'
  return member.role === 'admin' ? 'admin' : 'member'
}
