import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Mark } from '../components/Mark'
import { Field, FormError } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { demoMode } from '../lib/config'
import { messageFrom } from '../lib/errors'
import { usePageTitle } from '../lib/usePageTitle'

export function ResetPasswordPage() {
  const { user, recoveringPassword, updatePassword } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  usePageTitle('Reset password')

  const canReset = Boolean(user) && (recoveringPassword || demoMode)

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-10">
      <Mark className="h-20 w-20" alt="Did I Like That?" />
      <h1 className="mt-5 text-4xl">Choose a new password</h1>
      {canReset ? (
        <form
          className="mt-6 space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (password !== confirm) {
              setError('Those passwords didn’t match.')
              return
            }
            setSaving(true)
            setError(null)
            void updatePassword(password)
              .then(() => navigate('/', { replace: true }))
              .catch((caught: unknown) => setError(messageFrom(caught)))
              .finally(() => setSaving(false))
          }}
        >
          <Field label="New password" hint="At least 6 characters.">
            <input
              className="field"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              minLength={6}
            />
          </Field>
          <Field label="Confirm password">
            <input
              className="field"
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              minLength={6}
            />
          </Field>
          <FormError message={error} />
          <button type="submit" className="btn-primary w-full" disabled={saving}>
            {saving ? 'Saving…' : 'Save password'}
          </button>
        </form>
      ) : (
        <p className="mt-4 text-sm leading-relaxed text-muted">
          Open the reset link from your email to choose a new password. If the link expired, request another one from Sign in.
        </p>
      )}
      <p className="mt-6 text-sm text-muted">
        <Link to="/signin" className="font-semibold text-ember">
          Back to Sign in
        </Link>
      </p>
    </div>
  )
}
