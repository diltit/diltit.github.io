import { ChevronLeft } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { PersonName } from '../components/RankBadge'
import { ConfirmModal, Modal } from '../components/Modal'
import { VerdictBadge } from '../components/VerdictBadge'
import { Chip, EmptyState, Field, FormError, StatusBadge } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { US_STATES } from '../lib/constants'
import { messageFrom } from '../lib/errors'
import { formatCityState, matchesCityState, restaurantWhere } from '../lib/format'
import { usePageTitle } from '../lib/usePageTitle'
import type { DishEntry, GroupMember } from '../types'

export function GroupPage() {
  const { groupId = '' } = useParams()
  const { user } = useAuth()
  const data = useData()
  const toast = useToast()
  const navigate = useNavigate()
  const group = data.groups.find((item) => item.id === groupId)
  const [city, setCity] = useState('')
  const [stateCode, setStateCode] = useState('')
  const [recommending, setRecommending] = useState(false)
  const [confirm, setConfirm] = useState<{ title: string; body: string; confirmLabel: string; run: () => Promise<void> } | null>(null)
  usePageTitle(group?.name ?? 'Group')

  const membership = data.groupMembers.find((member) => member.groupId === groupId && member.userId === user?.id)
  const approved = membership?.status === 'approved'
  const isAdmin = approved && membership?.role === 'admin'
  const canModerate = Boolean(isAdmin || user?.isAdmin)

  const members = useMemo(
    () =>
      data.groupMembers
        .filter((member) => member.groupId === groupId && member.status === 'approved')
        .sort((a, b) => Number(b.role === 'admin') - Number(a.role === 'admin') || (a.profile?.displayName ?? '').localeCompare(b.profile?.displayName ?? '')),
    [data.groupMembers, groupId],
  )
  const pending = data.groupMembers.filter((member) => member.groupId === groupId && member.status === 'pending')
  const memberIds = useMemo(() => new Set(members.map((member) => member.userId)), [members])

  const places = useMemo(() => {
    const seen = new Map<string, { city: string; state: string; label: string }>()
    const consider = (cityName: string, stateName: string) => {
      const label = formatCityState(cityName, stateName)
      if (!label) return
      const key = label.toLowerCase()
      if (!seen.has(key)) seen.set(key, { city: cityName, state: stateName, label })
    }
    for (const dish of data.dishes) {
      if (!memberIds.has(dish.userId)) continue
      const restaurant = dish.restaurant ?? data.restaurants.find((item) => item.id === dish.restaurantId)
      if (restaurant) consider(restaurant.city, restaurant.state)
    }
    for (const item of data.groupRecommendations) {
      if (item.groupId !== groupId) continue
      const restaurant = item.restaurant ?? data.restaurants.find((place) => place.id === item.restaurantId)
      if (restaurant) consider(restaurant.city, restaurant.state)
    }
    return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label))
  }, [data.dishes, data.groupRecommendations, data.restaurants, groupId, memberIds])

  const recommendations = data.groupRecommendations.filter((item) => {
    if (item.groupId !== groupId) return false
    const restaurant = item.restaurant ?? data.restaurants.find((place) => place.id === item.restaurantId)
    return !restaurant || matchesCityState(restaurant, city, stateCode)
  })

  const dishes = data.dishes
    .filter((dish) => {
      if (!memberIds.has(dish.userId) || (dish.verdict !== 'loved' && dish.verdict !== 'liked')) return false
      const restaurant = dish.restaurant ?? data.restaurants.find((item) => item.id === dish.restaurantId)
      return !restaurant || matchesCityState(restaurant, city, stateCode)
    })
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || Number(b.mustOrderAgain) - Number(a.mustOrderAgain) || a.dishName.localeCompare(b.dishName))

  if (!user) return null
  if (!data.loaded) return <p className="text-muted">Loading your notebook…</p>
  if (!group) {
    return (
      <EmptyState
        title="That group isn’t here."
        body="It may have been removed."
        action={
          <Link to="/friends?tab=groups" className="btn-primary">
            Back to groups
          </Link>
        }
      />
    )
  }

  function run(action: () => Promise<void>, success: string) {
    void action()
      .then(() => toast(success))
      .catch((error: unknown) => toast(messageFrom(error)))
  }

  return (
    <div className="space-y-8">
      <Link to="/friends?tab=groups" className="inline-flex items-center gap-1 text-sm font-semibold text-ember">
        <ChevronLeft size={16} /> Groups
      </Link>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1>{group.name}</h1>
          {membership ? <StatusBadge kind={membership.status === 'approved' && membership.role === 'admin' ? 'admin' : membership.status === 'approved' ? 'member' : membership.status === 'pending' ? 'pending' : 'declined'} /> : null}
          {group.archivedAt ? <span className="inline-flex rounded-full bg-line px-2.5 py-1 text-xs font-semibold text-muted">Archived</span> : null}
        </div>
        {group.description ? <p className="max-w-xl text-sm leading-relaxed text-muted">{group.description}</p> : null}
        {formatCityState(group.city, group.state) ? (
          <p className="text-sm text-muted">Home base · {formatCityState(group.city, group.state)}</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {!group.archivedAt && (!membership || membership.status === 'declined') ? (
            <button type="button" className="btn-primary" data-testid="request-join" onClick={() => run(() => data.requestToJoin(group.id), 'Request sent')}>
              {membership?.status === 'declined' ? 'Request again' : 'Request to Join'}
            </button>
          ) : null}
          {membership?.status === 'pending' ? (
            <button type="button" className="btn-secondary" onClick={() => run(() => data.leaveGroup(group.id), 'Request cancelled')}>
              Cancel request
            </button>
          ) : null}
          {approved ? (
            <button
              type="button"
              className="btn-ghost text-clay"
              onClick={() =>
                setConfirm({
                  title: `Leave ${group.name}?`,
                  body: 'You can ask to join again later.',
                  confirmLabel: 'Leave group',
                  run: () => data.leaveGroup(group.id),
                })
              }
            >
              Leave group
            </button>
          ) : null}
          {canModerate && !group.archivedAt ? (
            <button
              type="button"
              className="btn-secondary"
              data-testid="archive-group"
              onClick={() =>
                setConfirm({
                  title: `Archive ${group.name}?`,
                  body: 'The group leaves browse lists. You can restore it later.',
                  confirmLabel: 'Archive group',
                  run: () => data.archiveGroup(group.id),
                })
              }
            >
              Archive group
            </button>
          ) : null}
          {canModerate && group.archivedAt ? (
            <button type="button" className="btn-secondary" onClick={() => run(() => data.unarchiveGroup(group.id), 'Group restored')}>
              Unarchive group
            </button>
          ) : null}
          {canModerate ? (
            <button
              type="button"
              className="btn-ghost text-clay"
              data-testid="delete-group"
              onClick={() =>
                setConfirm({
                  title: `Delete ${group.name}?`,
                  body: 'This removes the group, its members, and its recommendations.',
                  confirmLabel: 'Delete group',
                  run: async () => {
                    await data.deleteGroup(group.id)
                    toast('Group deleted')
                    navigate('/friends?tab=groups')
                  },
                })
              }
            >
              Delete group
            </button>
          ) : null}
        </div>
      </div>
      {group.archivedAt ? (
        <p className="rounded-2xl bg-goldSoft px-3 py-2 text-sm text-ink">This group is archived, so it no longer shows up in browse lists.</p>
      ) : null}

      {isAdmin && pending.length > 0 ? (
        <section className="space-y-3">
          <h2>Waiting on you</h2>
          {pending.map((member) => (
            <article key={member.id} className="card flex flex-wrap items-center gap-3 px-4 py-3">
              {member.profile ? <Avatar name={member.profile.displayName} color={member.profile.avatarColor} src={member.profile.avatarUrl} /> : null}
              <div className="min-w-0 flex-1">
                <PersonName name={member.profile?.displayName ?? 'Someone'} rank={member.profile?.rank} />
                {member.profile ? <p className="text-sm text-muted">@{member.profile.handle}</p> : null}
              </div>
              <button type="button" className="btn-primary" data-testid="approve-join" onClick={() => run(() => data.reviewJoinRequest(member.id, 'approved'), 'Request approved')}>
                Approve
              </button>
              <button type="button" className="btn-secondary" onClick={() => run(() => data.reviewJoinRequest(member.id, 'declined'), 'Request declined')}>
                Decline
              </button>
            </article>
          ))}
        </section>
      ) : null}

      <section className="space-y-3">
        <h2>Members</h2>
        {members.length === 0 && !approved && !user.isAdmin && group.createdBy !== user.id ? (
          <EmptyState title="Members stay inside the group." body="Join this group to see who belongs." />
        ) : (
          members.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              isAdmin={Boolean(isAdmin)}
              isYou={member.userId === user.id}
              onPromote={() => run(() => data.promoteGroupMember(member.id), `${member.profile?.displayName ?? 'Member'} is now an admin`)}
              onRemove={() =>
                setConfirm({
                  title: `Remove ${member.profile?.displayName ?? 'this member'}?`,
                  body: 'They can request to join again.',
                  confirmLabel: 'Remove',
                  run: () => data.removeGroupMember(member.id),
                })
              }
            />
          ))
        )}
      </section>

      {approved ? (
        <>
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2>What the group orders</h2>
                <p className="mt-1 text-sm text-muted">Loved and liked dishes, plus anything a member recommended straight to the group.</p>
              </div>
              <button type="button" className="btn-primary" onClick={() => setRecommending(true)}>
                Recommend a dish
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="sr-only">Filter group dishes by city</span>
                <input className="field" data-testid="group-city-filter" placeholder="City" value={city} onChange={(event) => setCity(event.target.value)} />
              </label>
              <label className="block">
                <span className="sr-only">Filter group dishes by state</span>
                <select className="field" data-testid="group-state-filter" aria-label="Filter group dishes by state" value={stateCode} onChange={(event) => setStateCode(event.target.value)}>
                  <option value="">All states</option>
                  {US_STATES.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.code} — {item.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {places.length > 0 ? (
              <div className="flex gap-2 overflow-x-auto pb-1">
                <Chip pressed={!city && !stateCode} onClick={() => { setCity(''); setStateCode('') }}>
                  All cities
                </Chip>
                {places.map((place) => (
                  <Chip
                    key={place.label}
                    pressed={city.toLowerCase() === place.city.toLowerCase() && stateCode.toLowerCase() === place.state.toLowerCase()}
                    onClick={() => {
                      setCity(place.city)
                      setStateCode(place.state)
                    }}
                  >
                    {place.label}
                  </Chip>
                ))}
              </div>
            ) : null}

            <div className="space-y-3">
              <h3 className="text-lg">Recommended to the group</h3>
              {recommendations.length === 0 ? (
                <EmptyState title="Nothing recommended for this filter." body="Share a dish the group should order, or clear the city filter." />
              ) : (
                recommendations.map((item) => {
                  const restaurant = item.restaurant ?? data.restaurants.find((place) => place.id === item.restaurantId)
                  return (
                    <article key={item.id} className="card px-4 py-4" data-testid="group-recommendation">
                      <p className="text-sm text-muted">{item.fromUser?.displayName ?? 'A member'} recommended</p>
                      <h3 className="mt-1 text-xl">{item.dishName}</h3>
                      <p className="mt-1 text-sm text-muted">
                        {restaurant ? (
                          <Link to={`/restaurants/${restaurant.id}`} className="font-medium text-ember">
                            {restaurant.name}
                          </Link>
                        ) : (
                          'Place removed'
                        )}
                        {restaurant && restaurantWhere(restaurant) ? ` · ${restaurantWhere(restaurant)}` : ''}
                      </p>
                      {item.note ? <p className="mt-3 text-sm leading-relaxed">“{item.note}”</p> : null}
                    </article>
                  )
                })
              )}
            </div>

            <div className="space-y-3">
              <h3 className="text-lg">Loved and liked</h3>
              {dishes.length === 0 ? (
                <EmptyState title="No loved or liked dishes here." body="Members’ favorites show up once they log them. Filter by the city you’re visiting." />
              ) : (
                dishes.map((dish) => <GroupDish key={dish.id} dish={dish} />)
              )}
            </div>
          </section>
          {recommending ? (
            <Modal title="Recommend to the group" onClose={() => setRecommending(false)}>
              <GroupRecommendForm
                restaurants={data.restaurants}
                onCancel={() => setRecommending(false)}
                onSubmit={async (input) => {
                  await data.sendGroupRecommendation({ ...input, groupId: group.id })
                  toast('Shared with the group')
                  setRecommending(false)
                }}
              />
            </Modal>
          ) : null}
        </>
      ) : (
        <EmptyState title="Recommendations stay inside the group." body="Once an admin approves you, you’ll see what members loved and anything they recommended for a trip." />
      )}

      {confirm ? (
        <ConfirmModal title={confirm.title} body={confirm.body} confirmLabel={confirm.confirmLabel} onConfirm={confirm.run} onClose={() => setConfirm(null)} />
      ) : null}
    </div>
  )
}

function MemberRow({
  member,
  isAdmin,
  isYou,
  onPromote,
  onRemove,
}: {
  member: GroupMember
  isAdmin: boolean
  isYou: boolean
  onPromote: () => void
  onRemove: () => void
}) {
  const person = member.profile
  return (
    <article className="card flex flex-wrap items-center gap-3 px-4 py-3">
      {person ? <Avatar name={person.displayName} color={person.avatarColor} src={person.avatarUrl} /> : null}
      <div className="min-w-0 flex-1">
        <PersonName name={`${person?.displayName ?? 'Member'}${isYou ? ' (you)' : ''}`} rank={person?.rank} />
        {person ? <p className="text-sm text-muted">@{person.handle}</p> : null}
      </div>
      <StatusBadge kind={member.role === 'admin' ? 'admin' : 'member'} />
      {isAdmin && !isYou && member.role !== 'admin' ? (
        <button type="button" className="btn-secondary" onClick={onPromote}>
          Promote
        </button>
      ) : null}
      {isAdmin && !isYou ? (
        <button type="button" className="btn-ghost text-clay" onClick={onRemove}>
          Remove
        </button>
      ) : null}
    </article>
  )
}

function GroupDish({ dish }: { dish: DishEntry }) {
  const where = dish.restaurant ? restaurantWhere(dish.restaurant) : ''
  return (
    <Link to={`/restaurants/${dish.restaurantId}`} className="card block px-4 py-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{dish.dishName}</p>
          <p className="mt-1 text-sm text-muted">
            {dish.author?.displayName ?? 'A member'}
            {dish.restaurant ? ` · ${dish.restaurant.name}` : ''}
            {where ? ` · ${where}` : ''}
            {dish.rating ? ` · ${dish.rating}/5` : ''}
          </p>
        </div>
        <VerdictBadge verdict={dish.verdict} />
      </div>
    </Link>
  )
}

function GroupRecommendForm({
  restaurants,
  onSubmit,
  onCancel,
}: {
  restaurants: { id: string; name: string; city: string; state: string }[]
  onSubmit: (input: { restaurantId: string; dishName: string; note: string }) => Promise<void>
  onCancel: () => void
}) {
  const [restaurantId, setRestaurantId] = useState(restaurants[0]?.id ?? '')
  const [dishName, setDishName] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  return (
    <form
      className="sheet-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        setSaving(true)
        setError(null)
        void onSubmit({ restaurantId, dishName, note })
          .catch((caught: unknown) => setError(messageFrom(caught)))
          .finally(() => setSaving(false))
      }}
    >
      <div className="sheet-body">
        <Field label="Restaurant">
          <select className="field" value={restaurantId} onChange={(event) => setRestaurantId(event.target.value)}>
            {restaurants.map((restaurant) => (
              <option key={restaurant.id} value={restaurant.id}>
                {restaurant.name}
                {formatCityState(restaurant.city, restaurant.state) ? ` · ${formatCityState(restaurant.city, restaurant.state)}` : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Dish">
          <input className="field" value={dishName} onChange={(event) => setDishName(event.target.value)} maxLength={80} placeholder="The thing they should order" />
        </Field>
        <Field label="Note">
          <textarea className="field min-h-24 resize-y" value={note} onChange={(event) => setNote(event.target.value)} maxLength={280} placeholder="Why this one, in this city." />
        </Field>
        <FormError message={error} />
      </div>
      <div className="sheet-actions">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? 'Sharing…' : 'Share with group'}
        </button>
      </div>
    </form>
  )
}
