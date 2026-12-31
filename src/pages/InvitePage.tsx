import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { RankBadge } from '../components/RankBadge'
import { Mark } from '../components/Mark'
import { EmptyState, FormError } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { api } from '../lib/api'
import { messageFrom } from '../lib/errors'
import {
  clearPendingInvite,
  inviteIsComplete,
  inviteResultMessage,
  normalizeInviteToken,
  writePendingInvite,
} from '../lib/invites'
import { usePageTitle } from '../lib/usePageTitle'
import type { InviteAcceptResult, PublicProfile } from '../types'

export function InvitePage() {
  const { token: rawToken } = useParams()
  const token = normalizeInviteToken(rawToken)
  const { user } = useAuth()
  const data = useData()
  const navigate = useNavigate()
  const [inviter, setInviter] = useState<PublicProfile | null>(null)
  const [lookupDone, setLookupDone] = useState(false)
  const [result, setResult] = useState<InviteAcceptResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  usePageTitle(inviter ? `${inviter.displayName} invited you` : 'Invite')

  useEffect(() => {
    if (!token) {
      setLookupDone(true)
      setInviter(null)
      return
    }
    writePendingInvite(token)
    let cancelled = false
    api
      .lookupFriendInvite(token)
      .then((profile) => {
        if (cancelled) return
        setInviter(profile)
        setLookupDone(true)
      })
      .catch((caught: unknown) => {
        if (cancelled) return
        setError(messageFrom(caught))
        setLookupDone(true)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  useEffect(() => {
    if (!user || !token || !inviter || result) return
    let cancelled = false
    setWorking(true)
    api
      .acceptFriendInvite(token)
      .then(async (next) => {
        if (cancelled) return
        setResult(next)
        if (inviteIsComplete(next.status) || next.status === 'invalid') clearPendingInvite()
        if (next.status === 'accepted' || next.status === 'requested') {
          await data.refresh(['friendships', 'dishes'])
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(messageFrom(caught))
      })
      .finally(() => {
        if (!cancelled) setWorking(false)
      })
    return () => {
      cancelled = true
    }
  }, [user, token, inviter, result, data])

  if (!token || (lookupDone && !inviter && !error)) {
    return (
      <InviteShell>
        <EmptyState
          title="That invite link doesn’t work."
          body="It may have been reset, or the address was copied wrong."
          action={
            <Link to={user ? '/friends' : '/signin'} className="btn-primary">
              {user ? 'Back to friends' : 'Sign in'}
            </Link>
          }
        />
      </InviteShell>
    )
  }

  return (
    <InviteShell>
      <div className="card space-y-4 p-5" data-testid="invite-landing">
        <div className="flex items-center gap-3">
          {inviter ? <Avatar name={inviter.displayName} color={inviter.avatarColor} src={inviter.avatarUrl} size="lg" /> : null}
          <div>
            <h1 className="text-3xl">{inviter ? `${inviter.displayName} invited you` : 'Opening invite…'}</h1>
            {inviter ? (
              <p className="flex items-center gap-2 text-muted">
                @{inviter.handle} <RankBadge rank={inviter.rank} />
              </p>
            ) : null}
          </div>
        </div>
        <p className="text-sm leading-relaxed text-muted">
          Did I Like That? is a pocket notebook for the dishes worth repeating. Connect so you can see each other’s notes.
        </p>
        <FormError message={error} />
        {!user ? (
          <div className="flex flex-wrap gap-2">
            <Link to={`/signin?invite=${token}&mode=up`} className="btn-primary" data-testid="invite-create-account">
              Create account
            </Link>
            <Link to={`/signin?invite=${token}`} className="btn-secondary" data-testid="invite-sign-in">
              Sign in
            </Link>
          </div>
        ) : working || !result ? (
          <p className="text-sm text-muted">Connecting you with {inviter?.displayName ?? 'your friend'}…</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed" data-testid="invite-result">
              {inviteResultMessage(result)}
            </p>
            <button type="button" className="btn-primary" onClick={() => navigate('/friends')}>
              Go to friends
            </button>
          </div>
        )}
      </div>
    </InviteShell>
  )
}

function InviteShell({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-10">
      <Link to={user ? '/' : '/signin'} className="mb-6 flex items-center gap-2.5">
        <Mark className="h-12 w-12" alt="Did I Like That?" />
        <span className="font-serif text-lg">Did I Like That?</span>
      </Link>
      {children}
    </div>
  )
}
