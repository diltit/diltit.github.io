import { ChevronLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { DishCard } from '../components/DishCard'
import { DishForm, RecommendForm, RestaurantForm } from '../components/Forms'
import { ConfirmModal, Modal } from '../components/Modal'
import { Avatar } from '../components/Avatar'
import { PersonName } from '../components/RankBadge'
import { ThankYouPrompt } from '../components/ThankYouPrompt'
import { EmptyState } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { messageFrom } from '../lib/errors'
import { restaurantMeta } from '../lib/format'
import { verdictRank } from '../lib/format'
import { isOnWantList } from '../lib/search'
import { usePageTitle } from '../lib/usePageTitle'
import type { DishEntry, DishInput, DishSaveResult, GroupRecommendationInput, PublicProfile, RecMatch, RecommendationInput, RestaurantInput } from '../types'

export function RestaurantPage() {
  const { restaurantId } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const data = useData()
  const toast = useToast()
  const restaurant = data.restaurants.find((item) => item.id === restaurantId)
  const [editing, setEditing] = useState(false)
  const [dishModal, setDishModal] = useState<{ dish?: DishEntry } | null>(null)
  const [recommend, setRecommend] = useState<{ dishName: string; dishId: string | null } | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; body: string; confirmLabel: string; run: () => Promise<void> } | null>(null)
  const [thankYou, setThankYou] = useState<DishSaveResult | null>(null)
  usePageTitle(restaurant?.name ?? 'Restaurant')

  if (!user) return null
  if (!data.loaded) return <p className="text-muted">Loading your notebook…</p>
  if (!restaurant) {
    return (
      <EmptyState
        title="That place isn’t here."
        body="It may have been removed."
        action={
          <Link to="/restaurants" className="btn-primary">
            Back to restaurants
          </Link>
        }
      />
    )
  }

  const mine = data.dishes
    .filter((dish) => dish.restaurantId === restaurant.id && dish.userId === user.id)
    .sort((a, b) => b.triedAt.localeCompare(a.triedAt))
  const friendGroups = groupFriendDishes(
    data.dishes.filter((dish) => dish.restaurantId === restaurant.id && dish.userId !== user.id),
  )
  const suggestions = [...new Set(data.dishes.filter((dish) => dish.restaurantId === restaurant.id).map((dish) => dish.dishName))].slice(0, 8)
  const owner = restaurant.createdBy === user.id

  async function onSaveRestaurant(input: RestaurantInput) {
    await data.saveRestaurant(input, restaurant?.id)
    toast('Restaurant updated')
    setEditing(false)
  }

  async function onSaveDish(input: DishInput) {
    const editingDish = dishModal?.dish
    const result = await data.saveDish({ ...input, restaurantId: restaurant?.id ?? input.restaurantId }, editingDish?.id)
    toast(editingDish ? 'Dish updated' : 'Dish logged')
    setDishModal(null)
    if (!editingDish && (result.match || result.nearbyRecs.length > 0)) setThankYou(result)
  }

  async function onSend(input: RecommendationInput) {
    await data.sendRecommendation({ ...input, restaurantId: restaurant?.id ?? input.restaurantId })
    toast('Recommendation sent')
    setRecommend(null)
  }

  async function onSendGroup(input: GroupRecommendationInput) {
    await data.sendGroupRecommendation({ ...input, restaurantId: restaurant?.id ?? input.restaurantId })
    toast('Shared with the group')
    setRecommend(null)
  }

  return (
    <div className="space-y-6">
      <Link to="/restaurants" className="inline-flex items-center gap-1 text-sm font-semibold text-ember">
        <ChevronLeft size={16} /> Restaurants
      </Link>
      <div>
        <h1>{restaurant.name}</h1>
        <p className="mt-2 text-muted">{restaurantMeta(restaurant) || 'No cuisine or city yet'}</p>
        {restaurant.notes ? <p className="mt-3 max-w-xl text-sm leading-relaxed">{restaurant.notes}</p> : null}
        {restaurant.creator ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-muted">
            <Avatar name={restaurant.creator.displayName} color={restaurant.creator.avatarColor} src={restaurant.creator.avatarUrl} size="sm" />
            Added by {owner ? 'you' : restaurant.creator.displayName}
          </p>
        ) : null}
        {owner ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>
              Edit place
            </button>
            <button
              type="button"
              className="btn-ghost text-clay"
              onClick={() =>
                setConfirm({
                  title: `Delete ${restaurant.name}?`,
                  body: 'You can delete this place only if nobody else has logged a dish, sent a recommendation, or saved a want-to-try here. Your own logs at this place will be removed.',
                  confirmLabel: 'Delete restaurant',
                  run: async () => {
                    await data.deleteRestaurant(restaurant.id)
                    toast('Restaurant deleted')
                    navigate('/restaurants')
                  },
                })
              }
            >
              Delete
            </button>
          </div>
        ) : null}
      </div>

      <button type="button" className="btn-primary w-full sm:w-auto" onClick={() => setDishModal({})}>
        Log a dish
      </button>

      <section className="space-y-3">
        <h2>Your dishes</h2>
        {mine.length === 0 ? (
          <EmptyState title="Nothing logged here yet." body="If you order it, write down whether you’d get it again." />
        ) : (
          mine.map((dish) => (
            <DishCard
              key={dish.id}
              dish={dish}
              onEdit={() => setDishModal({ dish })}
              onRecommend={() => setRecommend({ dishName: dish.dishName, dishId: dish.id })}
              onThank={
                dish.recommenderId && !dish.thankedAt
                  ? () => {
                      void data
                        .thankRecommender(dish.id)
                        .then(() => toast('Thank-you sent'))
                        .catch((error: unknown) => toast(messageFrom(error)))
                    }
                  : undefined
              }
              onDelete={() =>
                setConfirm({
                  title: `Delete ${dish.dishName}?`,
                  body: 'This only removes your log. Friends keep theirs.',
                  confirmLabel: 'Delete dish',
                  run: async () => {
                    await data.deleteDish(dish.id)
                    toast('Dish deleted')
                  },
                })
              }
            />
          ))
        )}
      </section>

      <section className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <h2>Friends and groups at this table</h2>
          <button type="button" className="text-sm font-semibold text-ember" onClick={() => setRecommend({ dishName: '', dishId: null })}>
            Recommend a dish
          </button>
        </div>
        {friendGroups.length === 0 ? (
          <EmptyState title="No notes from other people yet." body="When a friend or someone in a group with you logs something here, it shows up in this list." />
        ) : (
          friendGroups.map((group) => (
            <div key={group.profile.id} className="space-y-3">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Avatar name={group.profile.displayName} color={group.profile.avatarColor} src={group.profile.avatarUrl} size="sm" />
                <PersonName name={group.profile.displayName} rank={group.profile.rank} />
                <span className="font-normal text-muted">@{group.profile.handle}</span>
              </p>
              {group.dishes.map((dish) => (
                <DishCard
                  key={dish.id}
                  dish={dish}
                  saved={isOnWantList(data.wantToTry, dish)}
                  onRecommend={() => setRecommend({ dishName: dish.dishName, dishId: dish.id })}
                  onSave={() => {
                    void data
                      .saveWantToTry({
                        restaurantId: restaurant.id,
                        dishName: dish.dishName,
                        note: dish.notes,
                      })
                      .then(() => toast('Saved to Want to Try'))
                      .catch((error: unknown) => toast(messageFrom(error)))
                  }}
                />
              ))}
            </div>
          ))
        )}
      </section>

      {editing ? (
        <Modal title="Edit restaurant" onClose={() => setEditing(false)}>
          <RestaurantForm initial={restaurant} restaurants={data.restaurants} onSubmit={onSaveRestaurant} onCancel={() => setEditing(false)} />
        </Modal>
      ) : null}

      {dishModal ? (
        <Modal title={dishModal.dish ? 'Edit dish' : 'Log a dish'} onClose={() => setDishModal(null)}>
          <DishForm
            key={dishModal.dish?.id ?? 'new'}
            restaurantId={restaurant.id}
            restaurantName={restaurant.name}
            suggestions={suggestions}
            initial={dishModal.dish}
            onSubmit={onSaveDish}
            onCancel={() => setDishModal(null)}
          />
        </Modal>
      ) : null}

      {recommend ? (
        <Modal title="Recommend a dish" onClose={() => setRecommend(null)}>
          <RecommendForm
            key={`${recommend.dishId ?? 'custom'}-${recommend.dishName}`}
            friends={data.friends}
            groups={data.myGroups}
            restaurantId={restaurant.id}
            restaurantName={restaurant.name}
            suggestions={suggestions}
            initialDishName={recommend.dishName}
            initialDishId={recommend.dishId}
            onSubmit={onSend}
            onSubmitGroup={onSendGroup}
            onCancel={() => setRecommend(null)}
          />
        </Modal>
      ) : null}

      {thankYou ? (
        <ThankYouPrompt
          result={thankYou}
          people={[
            ...data.friends,
            ...data.groupMembers.map((member) => member.profile).filter((person): person is PublicProfile => Boolean(person)),
          ]}
          onThank={async (dishId) => {
            await data.thankRecommender(dishId)
            toast('Thank-you sent')
          }}
          onLink={async (dishId, match: RecMatch) => {
            await data.linkDishRecommendation(dishId, match.kind, match.recommendationId)
            setThankYou({ id: dishId, match, nearbyRecs: [] })
          }}
          onClose={() => setThankYou(null)}
        />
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

function groupFriendDishes(dishes: DishEntry[]): { profile: PublicProfile; dishes: DishEntry[] }[] {
  const groups = new Map<string, { profile: PublicProfile; dishes: DishEntry[] }>()
  for (const dish of dishes) {
    if (!dish.author) continue
    const group = groups.get(dish.userId) ?? { profile: dish.author, dishes: [] }
    group.dishes.push(dish)
    groups.set(dish.userId, group)
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      dishes: [...group.dishes].sort((a, b) => verdictRank(a.verdict) - verdictRank(b.verdict) || b.triedAt.localeCompare(a.triedAt)),
    }))
    .sort((a, b) => a.profile.displayName.localeCompare(b.profile.displayName))
}
