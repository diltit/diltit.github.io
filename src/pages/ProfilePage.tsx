import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { ConfirmModal } from '../components/Modal'
import { Field, FormError } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'
import { api, demoMode } from '../lib/api'
import { AVATAR_COLORS } from '../lib/constants'
import { messageFrom } from '../lib/errors'
import { cx } from '../lib/format'
import { usePageTitle } from '../lib/usePageTitle'

export function ProfilePage() {
  const { user, updateProfile, signOut, reload } = useAuth()
  const { refresh } = useData()
  const toast = useToast()
  const navigate = useNavigate()
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [handle, setHandle] = useState(user?.handle ?? '')
  const [avatarColor, setAvatarColor] = useState(user?.avatarColor ?? AVATAR_COLORS[0].value)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  usePageTitle('You')

  if (!user) return null

  return (
    <div className="space-y-6">
      <div>
        <h1>You</h1>
        <p className="mt-1 text-sm text-muted">This is how friends see you on a dish.</p>
      </div>
      <div className="card flex items-center gap-4 p-5">
        <Avatar name={displayName || user.displayName} color={avatarColor} size="lg" />
        <div>
          <p className="font-serif text-2xl">{displayName || user.displayName}</p>
          <p className="text-muted">@{handle || user.handle}</p>
          {user.email ? <p className="mt-1 text-sm text-muted">{user.email}</p> : null}
        </div>
      </div>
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
      {demoMode ? <p className="text-sm text-muted">Demo Mode keeps this profile in this browser only.</p> : null}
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
