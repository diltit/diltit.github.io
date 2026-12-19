import { useEffect } from 'react'
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AppShell, Layout } from './components/Layout'
import { Mark } from './components/Mark'
import { EmptyState } from './components/ui'
import { AuthProvider, useAuth } from './context/AuthContext'
import { DataProvider } from './context/DataContext'
import { ToastProvider } from './context/ToastContext'
import { AuthPage } from './pages/AuthPage'
import { FriendsPage } from './pages/FriendsPage'
import { GroupPage } from './pages/GroupPage'
import { AdminPage } from './pages/AdminPage'
import { HomePage } from './pages/HomePage'
import { ProfilePage } from './pages/ProfilePage'
import { RecommendationsPage } from './pages/RecommendationsPage'
import { RestaurantPage } from './pages/RestaurantPage'
import { RestaurantsPage } from './pages/RestaurantsPage'
import { SetupPage } from './pages/SetupPage'
import { usePageTitle } from './lib/usePageTitle'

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
        <AppRoutes />
      </BrowserRouter>
    </DataProvider>
  )
}

function AppRoutes() {
  const { user } = useAuth()
  return (
    <Routes>
      <Route path="/signin" element={user ? <Navigate to="/" replace /> : <AuthPage />} />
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
          <Route path="/restaurants" element={<RestaurantsPage />} />
          <Route path="/restaurants/:restaurantId" element={<RestaurantPage />} />
          <Route path="/recommendations" element={<RecommendationsPage />} />
          <Route path="/friends" element={<FriendsPage />} />
          <Route path="/friends/groups/:groupId" element={<GroupPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  )
}

function RequireAuth() {
  const { user } = useAuth()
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
