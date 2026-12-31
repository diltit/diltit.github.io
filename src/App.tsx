import { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AppShell, Layout } from './components/Layout'
import { Mark } from './components/Mark'
import { PendingInviteRedirect } from './components/PendingInviteRedirect'
import { EmptyState } from './components/ui'
import { AuthProvider, useAuth } from './context/AuthContext'
import { DataProvider } from './context/DataContext'
import { ToastProvider } from './context/ToastContext'
import { AuthPage } from './pages/AuthPage'
import { HomePage } from './pages/HomePage'
import { ResetPasswordPage } from './pages/ResetPasswordPage'
import { SetupPage } from './pages/SetupPage'
import { usePageTitle } from './lib/usePageTitle'

const AdminPage = lazy(() => import('./pages/AdminPage').then((module) => ({ default: module.AdminPage })))
const FriendsPage = lazy(() => import('./pages/FriendsPage').then((module) => ({ default: module.FriendsPage })))
const GroupPage = lazy(() => import('./pages/GroupPage').then((module) => ({ default: module.GroupPage })))
const InvitePage = lazy(() => import('./pages/InvitePage').then((module) => ({ default: module.InvitePage })))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((module) => ({ default: module.NotificationsPage })))
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((module) => ({ default: module.ProfilePage })))
const RecommendationsPage = lazy(() => import('./pages/RecommendationsPage').then((module) => ({ default: module.RecommendationsPage })))
const RestaurantPage = lazy(() => import('./pages/RestaurantPage').then((module) => ({ default: module.RestaurantPage })))
const RestaurantsPage = lazy(() => import('./pages/RestaurantsPage').then((module) => ({ default: module.RestaurantsPage })))

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </ToastProvider>
  )
}

function Gate() {
  const { ready, bootError, signOut } = useAuth()
  if (!ready) return <Splash />
  if (bootError) {
    return (
      <div className="grid min-h-screen place-items-center bg-paper px-6 text-center">
        <div className="max-w-md">
          <Mark className="mx-auto h-24 w-24" alt="Did I Like That?" />
          <h1 className="mt-4 text-3xl">Couldn’t open your notebook.</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">{bootError}</p>
          <button type="button" className="btn-primary mt-5" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </div>
    )
  }
  return (
    <DataProvider>
      <BrowserRouter>
        <ScrollToTop />
        <PendingInviteRedirect />
        <AppRoutes />
      </BrowserRouter>
    </DataProvider>
  )
}

function AppRoutes() {
  const { user, recoveringPassword } = useAuth()
  return (
    <Routes>
      <Route path="/signin" element={user && !recoveringPassword ? <Navigate to="/" replace /> : <AuthPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route
        path="/invite/:token"
        element={
          <Suspense fallback={<Splash />}>
            <InvitePage />
          </Suspense>
        }
      />
      <Route
        path="/setup"
        element={
          <AppShell showNav={Boolean(user)}>
            <SetupPage />
          </AppShell>
        }
      />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route path="/" element={<HomePage />} />
          <Route
            path="/restaurants"
            element={
              <Suspense fallback={<p className="text-muted">Loading…</p>}>
                <RestaurantsPage />
              </Suspense>
            }
          />
          <Route
            path="/restaurants/:restaurantId"
            element={
              <Suspense fallback={<p className="text-muted">Loading…</p>}>
                <RestaurantPage />
              </Suspense>
            }
          />
          <Route
            path="/recommendations"
            element={
              <Suspense fallback={<p className="text-muted">Loading…</p>}>
                <RecommendationsPage />
              </Suspense>
            }
          />
          <Route
            path="/friends"
            element={
              <Suspense fallback={<p className="text-muted">Loading…</p>}>
                <FriendsPage />
              </Suspense>
            }
          />
          <Route
            path="/friends/groups/:groupId"
            element={
              <Suspense fallback={<p className="text-muted">Loading…</p>}>
                <GroupPage />
              </Suspense>
            }
          />
          <Route
            path="/notifications"
            element={
              <Suspense fallback={<p className="text-muted">Loading…</p>}>
                <NotificationsPage />
              </Suspense>
            }
          />
          <Route
            path="/profile"
            element={
              <Suspense fallback={<p className="text-muted">Loading…</p>}>
                <ProfilePage />
              </Suspense>
            }
          />
          <Route
            path="/admin"
            element={
              <Suspense fallback={<p className="text-muted">Loading the dashboard…</p>}>
                <AdminPage />
              </Suspense>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  )
}

function RequireAuth() {
  const { user, recoveringPassword } = useAuth()
  if (recoveringPassword) return <Navigate to="/reset-password" replace />
  if (!user) return <Navigate to="/signin" replace />
  return <Outlet />
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function Splash() {
  return (
    <div className="grid min-h-screen place-items-center bg-paper">
      <div className="text-center">
        <Mark className="mx-auto h-24 w-24" alt="Did I Like That?" />
        <p className="mt-4 font-serif text-2xl">Did I Like That?</p>
      </div>
    </div>
  )
}

function NotFoundPage() {
  usePageTitle('Not found')
  return (
    <EmptyState
      title="That page isn’t on the menu."
      body="The link may be old, or the dish wandered off."
      action={
        <Link to="/" className="btn-primary">
          Back home
        </Link>
      }
    />
  )
}
