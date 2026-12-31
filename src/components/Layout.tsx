import { CircleUser, House, Send, Shield, Users, UtensilsCrossed, X, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { demoMode } from '../lib/config'
import { cx } from '../lib/format'
import { Avatar } from './Avatar'
import { Mark } from './Mark'
import { NotificationBell } from './NotificationBell'
import { RankBadge } from './RankBadge'
import { UpdateBanner } from './UpdateBanner'

const DISMISS_KEY = 'diltit.demoBanner.dismissed'

export function Layout() {
  return (
    <AppShell showNav>
      <Outlet />
    </AppShell>
  )
}

export function AppShell({ showNav, children }: { showNav: boolean; children: ReactNode }) {
  const { user } = useAuth()
  const data = useData()
  const incomingRecs = user ? data.recommendations.filter((item) => item.toUserId === user.id).length : 0
  const incomingFriends = data.incomingRequests.length + data.adminJoinRequests.length

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_minmax(0,1fr)]" data-testid="app-shell">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-cream focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      {showNav ? <Sidebar recs={incomingRecs} friends={incomingFriends} /> : null}
      <div className="min-w-0">
        {showNav ? (
          <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-line/80 bg-paper/90 px-4 py-3 backdrop-blur lg:hidden">
            <Link to="/" className="flex items-center gap-2.5">
              <Mark className="h-10 w-10" />
              <span className="font-serif text-lg leading-none">Did I Like That?</span>
            </Link>
            {user ? (
              <div className="flex items-center gap-2">
                {user.isAdmin ? (
                  <Link to="/admin" className="rounded-full px-2 py-1 text-xs font-semibold text-ember" data-testid="mobile-admin-link">
                    Admin
                  </Link>
                ) : null}
                <NotificationBell />
                <Link to="/profile" aria-label="Your profile" data-testid="header-avatar">
                  <Avatar name={user.displayName} color={user.avatarColor} src={user.avatarUrl} size="sm" />
                </Link>
              </div>
            ) : null}
          </header>
        ) : (
          <header className="flex items-center px-4 py-4">
            <Link to={user ? '/' : '/signin'} className="flex items-center gap-2.5">
              <Mark className="h-10 w-10" />
              <span className="font-serif text-lg leading-none">Did I Like That?</span>
            </Link>
          </header>
        )}
        <DemoBanner />
        <UpdateBanner />
        {data.loadError ? <p className="bg-emberSoft px-4 py-2 text-sm text-ember">{data.loadError}</p> : null}
        <main id="content" className="mx-auto w-full max-w-3xl px-4 pb-32 pt-5 lg:px-8 lg:pb-16 lg:pt-8">
          {children}
        </main>
      </div>
      {showNav ? <BottomNav recs={incomingRecs} friends={incomingFriends} /> : null}
    </div>
  )
}

function DemoBanner() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })
  if (!demoMode || hidden) return null
  return (
    <div className="border-b border-gold/20 bg-goldSoft px-4 py-2 text-sm text-ink" data-testid="demo-banner" role="status">
      <div className="mx-auto flex max-w-3xl items-start justify-between gap-3 lg:px-4">
        <p className="leading-snug">
          <span className="mr-2 inline-flex rounded-full bg-gold/15 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-gold">
            Demo
          </span>
          Notes stay in this browser.{' '}
          <Link to="/setup" className="whitespace-nowrap font-semibold underline underline-offset-2">
            Connect Supabase
          </Link>
        </p>
        <button
          type="button"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-gold/10"
          aria-label="Dismiss demo mode notice"
          onClick={() => {
            try {
              localStorage.setItem(DISMISS_KEY, '1')
            } catch {
              /* ignore quota errors */
            }
            setHidden(true)
          }}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  )
}

function Sidebar({ recs, friends }: { recs: number; friends: number }) {
  const { user } = useAuth()
  return (
    <aside className="sticky top-0 hidden h-screen flex-col border-r border-line bg-cream/80 px-4 py-6 lg:flex">
      <div className="flex items-center justify-between gap-2 px-2">
        <Link to="/" className="flex items-center gap-2.5">
          <Mark className="h-11 w-11" />
          <span className="font-serif text-lg leading-tight">Did I Like That?</span>
        </Link>
        <NotificationBell />
      </div>
      <nav className="mt-8 flex flex-col gap-1" aria-label="Primary">
        <SideLink to="/" label="Home" icon={House} end />
        <SideLink to="/restaurants" label="Restaurants" icon={UtensilsCrossed} />
        <SideLink to="/recommendations" label="Recs" icon={Send} count={recs} />
        <SideLink to="/friends" label="Friends" icon={Users} count={friends} />
        <SideLink to="/profile" label="You" icon={CircleUser} />
        {user?.isAdmin ? <SideLink to="/admin" label="Admin" icon={Shield} /> : null}
      </nav>
      <p className="mt-6 px-2 font-serif text-xs italic leading-relaxed text-clay">Never forget a great bite.</p>
      {user ? (
        <Link to="/profile" className="mt-auto flex items-center gap-3 rounded-2xl px-2 py-2 hover:bg-ink/5" data-testid="sidebar-avatar">
          <Avatar name={user.displayName} color={user.avatarColor} src={user.avatarUrl} />
          <span className="min-w-0">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-semibold">{user.displayName}</span>
              <RankBadge rank={user.rank} />
            </span>
            <span className="block truncate text-xs text-muted">@{user.handle}</span>
          </span>
        </Link>
      ) : null}
    </aside>
  )
}

function SideLink({
  to,
  label,
  icon: Icon,
  count = 0,
  end = false,
}: {
  to: string
  label: string
  icon: LucideIcon
  count?: number
  end?: boolean
}) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cx(
          'flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold',
          isActive ? 'bg-emberSoft text-ember' : 'text-ink hover:bg-ink/5',
        )
      }
    >
      <Icon size={18} />
      <span className="flex-1">{label}</span>
      {count > 0 ? <Count value={count} /> : null}
    </NavLink>
  )
}

function BottomNav({ recs, friends }: { recs: number; friends: number }) {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-cream/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      aria-label="Primary"
    >
      <div className="mx-auto flex max-w-3xl">
        <Tab to="/" label="Home" icon={House} end />
        <Tab to="/restaurants" label="Restaurants" icon={UtensilsCrossed} />
        <Tab to="/recommendations" label="Recs" icon={Send} count={recs} />
        <Tab to="/friends" label="Friends" icon={Users} count={friends} />
        <Tab to="/profile" label="You" icon={CircleUser} />
      </div>
    </nav>
  )
}

function Tab({
  to,
  label,
  icon: Icon,
  count = 0,
  end = false,
}: {
  to: string
  label: string
  icon: LucideIcon
  count?: number
  end?: boolean
}) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cx('flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold', isActive ? 'text-ember' : 'text-muted')
      }
    >
      <span className="relative">
        <Icon size={20} />
        {count > 0 ? (
          <span className="absolute -right-2 -top-1">
            <Count value={count} />
          </span>
        ) : null}
      </span>
      {label}
    </NavLink>
  )
}

function Count({ value }: { value: number }) {
  return (
    <span className="inline-flex min-h-4 min-w-4 items-center justify-center rounded-full bg-ember px-1 text-[10px] font-semibold leading-none text-white">
      {value}
    </span>
  )
}
