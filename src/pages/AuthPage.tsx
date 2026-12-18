import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Mark } from '../components/Mark'
import { Field, FormError } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { demoMode } from '../lib/config'
import { messageFrom } from '../lib/errors'
import { cx } from '../lib/format'
import { usePageTitle } from '../lib/usePageTitle'

export function AuthPage() {
  const { signIn, signUp } = useAuth()
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [handle, setHandle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  usePageTitle(mode === 'in' ? 'Sign in' : 'Create account')

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-10">
      <Mark className="h-12 w-12" />
      <h1 className="mt-5 text-4xl sm:text-5xl">Remember the dish, not just the place.</h1>
      <p className="mt-3 text-muted">A pocket notebook for the meals worth repeating — and the ones to skip next time.</p>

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

      <div className="mt-6 grid grid-cols-2 rounded-full bg-white p-1">
        <button type="button" className={cx('min-h-11 rounded-full text-sm font-semibold', mode === 'in' && 'bg-ember text-white')} aria-pressed={mode === 'in'} onClick={() => setMode('in')}>
          Sign in
        </button>
        <button type="button" className={cx('min-h-11 rounded-full text-sm font-semibold', mode === 'up' && 'bg-ember text-white')} aria-pressed={mode === 'up'} onClick={() => setMode('up')}>
          Create account
        </button>
      </div>

      <form
        className="mt-4 space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          setSaving(true)
          setError(null)
          setNotice(null)
          const action =
            mode === 'in'
              ? signIn(email, password)
              : signUp({ email, password, displayName, handle }).then((result) => {
                  if (result.needsConfirmation) {
                    setNotice('Check your email and confirm the account, then come back and sign in.')
                  }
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
        {notice ? <p className="rounded-2xl bg-sageSoft px-3 py-2 text-sm text-sage">{notice}</p> : null}
        <FormError message={error} />
        <button type="submit" className="btn-primary w-full" disabled={saving}>
          {saving ? 'Working…' : mode === 'in' ? 'Sign in' : 'Create account'}
        </button>
      </form>
      <p className="mt-6 text-sm text-muted">
        <Link to="/setup" className="font-semibold text-ember">
          How Demo Mode and Supabase work
        </Link>
      </p>
    </div>
  )
}
