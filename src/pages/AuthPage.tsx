import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Mark } from '../components/Mark'
import { Field, FormError } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/api'
import { demoMode } from '../lib/config'
import { messageFrom } from '../lib/errors'
import { normalizeInviteToken, writePendingInvite } from '../lib/invites'
import type { PublicProfile } from '../types'
import { cx } from '../lib/format'
import { usePageTitle } from '../lib/usePageTitle'

export function AuthPage() {
  const { signIn, signUp, requestPasswordReset } = useAuth()
  const [params] = useSearchParams()
  const inviteToken = normalizeInviteToken(params.get('invite'))
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>(params.get('mode') === 'up' ? 'up' : 'in')
  const [inviter, setInviter] = useState<PublicProfile | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [handle, setHandle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pendingEmail, setPendingEmail] = useState<string | null>(null)
  const [resetSent, setResetSent] = useState(false)
  const [saving, setSaving] = useState(false)
  usePageTitle(pendingEmail ? 'Check your email' : resetSent ? 'Check your email' : mode === 'in' ? 'Sign in' : mode === 'reset' ? 'Reset password' : 'Create account')

  useEffect(() => {
    if (pendingEmail) window.scrollTo(0, 0)
  }, [pendingEmail])

  useEffect(() => {
    if (!inviteToken) return
    writePendingInvite(inviteToken)
    let cancelled = false
    void api.lookupFriendInvite(inviteToken).then((profile) => {
      if (!cancelled) setInviter(profile)
    })
    return () => {
      cancelled = true
    }
  }, [inviteToken])

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-10">
      <div className="flex flex-col items-start">
        <Mark className="h-28 w-28" alt="Did I Like That?" />
        <p className="mt-3 font-serif text-lg text-ink">Did I Like That?</p>
        <p className="mt-1 font-serif text-sm italic text-clay">Never forget a great bite.</p>
      </div>
      <h1 className="mt-5 text-4xl sm:text-5xl">Remember the dish, not just the place.</h1>
      <p className="mt-3 text-muted">A pocket notebook for the meals worth repeating — and the ones to skip next time.</p>
      {inviter ? (
        <p className="card mt-4 px-4 py-3 text-sm" data-testid="invite-auth-banner">
          <span className="font-semibold">{inviter.displayName}</span> invited you. Sign in or create an account to connect.
        </p>
      ) : inviteToken ? (
        <p className="card mt-4 px-4 py-3 text-sm text-muted">This invite link will stay with you after you sign in.</p>
      ) : null}

      {demoMode ? (
        <div className="card mt-6 space-y-3 p-4">
          <p className="text-sm font-semibold">Take a look around</p>
          <button
            type="button"
            className="btn-primary w-full"
            data-testid="continue-as-eddie"
            disabled={saving}
            onClick={() => {
              setSaving(true)
              setError(null)
              void signIn('eddie@demo.local', 'demo')
                .catch((caught: unknown) => setError(messageFrom(caught)))
                .finally(() => setSaving(false))
            }}
          >
            Continue as Eddie
          </button>
          <p className="text-sm leading-relaxed text-muted">
            Every sample password is <span className="font-semibold text-ink">demo</span>. You can also sign in as maya@demo.local,
            jordan@demo.local, or sam@demo.local.
          </p>
        </div>
      ) : null}

      {resetSent ? (
        <section className="card mt-6 space-y-4 p-5" data-testid="reset-email-screen">
          <h2 className="text-3xl">Check your email</h2>
          <p className="text-sm leading-relaxed text-muted">
            If an account exists for <span className="font-semibold text-ink">{email.trim().toLowerCase()}</span>, we sent a reset link.
            Open it to choose a new password.
          </p>
          <button
            type="button"
            className="btn-primary w-full"
            onClick={() => {
              setResetSent(false)
              setMode('in')
              setError(null)
            }}
          >
            Back to Sign In
          </button>
        </section>
      ) : pendingEmail ? (
        <section className="card mt-6 space-y-4 p-5" data-testid="confirm-email-screen">
          <h2 className="text-3xl">Check your email</h2>
          <p className="text-sm leading-relaxed text-muted">
            Confirm your account from the link we sent to <span className="font-semibold text-ink">{pendingEmail}</span>. Then come back
            here and sign in.
          </p>
          {demoMode ? (
            <p className="text-sm leading-relaxed text-muted">
              Demo Mode doesn’t send a real email. Use Back to Sign In with the password you just chose.
            </p>
          ) : null}
          <button
            type="button"
            className="btn-primary w-full"
            data-testid="back-to-sign-in"
            onClick={() => {
              setEmail(pendingEmail)
              setPassword('')
              setMode('in')
              setError(null)
              setPendingEmail(null)
            }}
          >
            Back to Sign In
          </button>
          <button
            type="button"
            className="btn-secondary w-full"
            data-testid="use-different-email"
            onClick={() => {
              setEmail('')
              setPassword('')
              setMode('up')
              setError(null)
              setPendingEmail(null)
            }}
          >
            Use a different email
          </button>
        </section>
      ) : (
        <>
      {mode !== 'reset' ? (
      <div className="mt-6 grid grid-cols-2 rounded-full bg-white p-1">
        <button type="button" className={cx('min-h-11 rounded-full text-sm font-semibold', mode === 'in' && 'bg-ember text-white')} aria-pressed={mode === 'in'} onClick={() => setMode('in')}>
          Sign in
        </button>
        <button type="button" className={cx('min-h-11 rounded-full text-sm font-semibold', mode === 'up' && 'bg-ember text-white')} aria-pressed={mode === 'up'} onClick={() => setMode('up')}>
          Create account
        </button>
      </div>
      ) : (
        <h2 className="mt-6 text-3xl">Reset password</h2>
      )}

      <form
        className="mt-4 space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          setSaving(true)
          setError(null)
          const action =
            mode === 'reset'
              ? requestPasswordReset(email).then(() => setResetSent(true))
              : mode === 'in'
                ? signIn(email, password)
                : signUp({ email, password, displayName, handle }).then((result) => {
                    if (result.needsConfirmation) setPendingEmail(email.trim().toLowerCase())
                  })
          void action.catch((caught: unknown) => setError(messageFrom(caught))).finally(() => setSaving(false))
        }}
      >
        {mode === 'up' ? (
          <>
            <Field label="Name">
              <input className="field" value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="name" maxLength={40} />
            </Field>
            <Field label="Handle">
              <input
                className="field"
                value={handle}
                onChange={(event) => setHandle(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                placeholder="eddie"
                maxLength={20}
              />
            </Field>
          </>
        ) : null}
        <Field label="Email">
          <input className="field" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" inputMode="email" />
        </Field>
        {mode !== 'reset' ? (
        <Field label="Password" hint={mode === 'up' ? 'At least 6 characters.' : undefined}>
          <input
            className="field"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            minLength={6}
          />
        </Field>
        ) : (
          <p className="text-sm leading-relaxed text-muted">
            {demoMode
              ? 'Demo Mode does not send email. Every sample password is demo.'
              : 'We’ll email a link that lets you choose a new password.'}
          </p>
        )}
        <FormError message={error} />
        <button type="submit" className="btn-primary w-full" disabled={saving}>
          {saving ? 'Working…' : mode === 'in' ? 'Sign in' : mode === 'reset' ? 'Send reset link' : 'Create account'}
        </button>
        {mode === 'in' ? (
          <button
            type="button"
            className="w-full text-sm font-semibold text-ember"
            data-testid="forgot-password"
            onClick={() => {
              setMode('reset')
              setError(null)
            }}
          >
            Forgot password?
          </button>
        ) : null}
        {mode === 'reset' ? (
          <button
            type="button"
            className="w-full text-sm font-semibold text-ember"
            onClick={() => {
              setMode('in')
              setError(null)
            }}
          >
            Back to Sign in
          </button>
        ) : null}
      </form>
        </>
      )}
      <p className="mt-6 text-sm text-muted">
        <Link to="/setup" className="font-semibold text-ember">
          How Demo Mode and Supabase work
        </Link>
      </p>
    </div>
  )
}
