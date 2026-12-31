import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { InviteShareCard } from '../components/InviteShareCard'
import { RankProgress } from '../components/RankProgress'
import { ConfirmModal } from '../components/Modal'
import { Field, FormError } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { api, demoMode } from '../lib/api'
import { prepareAvatarImage } from '../lib/avatarImage'
import { AVATAR_COLORS } from '../lib/constants'
import { messageFrom } from '../lib/errors'
import { cx } from '../lib/format'
import { usePageTitle } from '../lib/usePageTitle'

export function ProfilePage() {
  const { user, updateProfile, uploadAvatar, removeAvatar, signOut, reload } = useAuth()
  const { refresh } = useData()
  const toast = useToast()
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [handle, setHandle] = useState(user?.handle ?? '')
  const [avatarColor, setAvatarColor] = useState(user?.avatarColor ?? AVATAR_COLORS[0].value)
  const [error, setError] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoProgress, setPhotoProgress] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  usePageTitle('You')

  useEffect(() => {
    void reload()
  }, [reload])

  if (!user) return null

  async function onPickPhoto(file: File | undefined) {
    if (!file) return
    setPhotoBusy(true)
    setPhotoError(null)
    setPhotoProgress('Preparing photo…')
    try {
      const prepared = await prepareAvatarImage(file)
      setPhotoProgress('Uploading…')
      await uploadAvatar(prepared)
      await refresh()
      toast('Profile photo saved')
    } catch (caught) {
      setPhotoError(messageFrom(caught))
    } finally {
      setPhotoBusy(false)
      setPhotoProgress(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1>You</h1>
        <p className="mt-1 text-sm text-muted">This is how friends see you on a dish.</p>
      </div>
      <div className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <button
          type="button"
          className="self-start rounded-full"
          data-testid="profile-avatar-button"
          aria-label="Change photo"
          onClick={() => fileRef.current?.click()}
          disabled={photoBusy}
        >
          <Avatar name={displayName || user.displayName} color={avatarColor} src={user.avatarUrl} size="lg" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-serif text-2xl">{displayName || user.displayName}</p>
          <p className="text-muted">@{handle || user.handle}</p>
          {user.email ? <p className="mt-1 text-sm text-muted">{user.email}</p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary"
              data-testid="change-photo"
              disabled={photoBusy}
              onClick={() => fileRef.current?.click()}
            >
              {user.avatarUrl ? 'Change photo' : 'Upload photo'}
            </button>
            {user.avatarUrl ? (
              <button
                type="button"
                className="btn-ghost text-clay"
                data-testid="remove-photo"
                disabled={photoBusy}
                onClick={() => setConfirmRemove(true)}
              >
                Remove photo
              </button>
            ) : null}
          </div>
          {photoProgress ? <p className="mt-2 text-sm text-muted">{photoProgress}</p> : null}
          <FormError message={photoError} />
        </div>
        <input
          ref={fileRef}
          className="sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          data-testid="avatar-file-input"
          onChange={(event) => {
            void onPickPhoto(event.target.files?.[0])
          }}
        />
      </div>
      <RankProgress points={user.points ?? 0} />
      <form
        className="space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          setSaving(true)
          setError(null)
          void updateProfile({ displayName, handle, avatarColor })
            .then(() => refresh())
            .then(() => toast('Profile saved'))
            .catch((caught: unknown) => setError(messageFrom(caught)))
            .finally(() => setSaving(false))
        }}
      >
        <Field label="Name">
          <input className="field" value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={40} />
        </Field>
        <Field label="Handle" hint="Letters, numbers, and underscores. 3–20 characters.">
          <div className="flex items-center rounded-2xl border border-line bg-white focus-within:border-ember">
            <span className="pl-3.5 text-muted">@</span>
            <input
              className="w-full bg-transparent px-2 py-3 text-base outline-none"
              value={handle}
              onChange={(event) => setHandle(event.target.value)}
              maxLength={20}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>
        </Field>
        <div>
          <span className="mb-1.5 block text-sm font-medium">Color</span>
          <div className="flex flex-wrap gap-2">
            {AVATAR_COLORS.map((color) => (
              <button
                key={color.id}
                type="button"
                aria-label={`Color ${color.label}`}
                aria-pressed={avatarColor.toLowerCase() === color.value.toLowerCase()}
                className={cx(
                  'h-11 w-11 rounded-full border-2',
                  avatarColor.toLowerCase() === color.value.toLowerCase() ? 'border-ink' : 'border-transparent',
                )}
                style={{ backgroundColor: color.value }}
                onClick={() => setAvatarColor(color.value)}
              />
            ))}
          </div>
        </div>
        <FormError message={error} />
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save profile'}
        </button>
      </form>
      <InviteShareCard />
      {demoMode ? <p className="text-sm text-muted">Demo Mode keeps this profile and photo in this browser only.</p> : null}
      {user.isAdmin ? (
        <Link to="/admin" className="btn-secondary inline-flex" data-testid="profile-admin-link">
          Open admin dashboard
        </Link>
      ) : null}
      <p className="font-serif text-sm italic text-clay">Never forget a great bite.</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            void signOut().then(() => navigate('/signin'))
          }}
        >
          Sign out
        </button>
        {demoMode && api.resetDemo ? (
          <button type="button" className="btn-ghost text-clay" onClick={() => setConfirmReset(true)}>
            Reset demo data
          </button>
        ) : null}
      </div>
      {confirmRemove ? (
        <ConfirmModal
          title="Remove your photo?"
          body="Friends will see your initials again until you upload another picture."
          confirmLabel="Remove photo"
          onClose={() => setConfirmRemove(false)}
          onConfirm={async () => {
            setPhotoBusy(true)
            setPhotoError(null)
            try {
              await removeAvatar()
              await refresh()
              toast('Profile photo removed')
            } catch (caught) {
              setPhotoError(messageFrom(caught))
              throw caught
            } finally {
              setPhotoBusy(false)
            }
          }}
        />
      ) : null}
      {confirmReset ? (
        <ConfirmModal
          title="Reset the sample notebook?"
          body="This puts Eddie’s sample places back and signs you in as Eddie. Anything you added in this browser goes away."
          confirmLabel="Reset demo data"
          onClose={() => setConfirmReset(false)}
          onConfirm={async () => {
            await api.resetDemo?.()
            await reload()
            await refresh()
            toast('Sample data restored')
            navigate('/')
          }}
        />
      ) : null}
    </div>
  )
}
