import { Suspense, lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { ErrorBoundary } from './components/ui/ErrorBoundary'
import { Skeleton } from './components/ui'
import AuthPage from './features/auth/AuthPage'
import ProfilePage from './features/auth/ProfilePage'
import HomePage from './features/matches/HomePage'
import './App.css'

const MatchCentre = lazy(() => import('./MatchCentre'))
const AdminDashboard = lazy(() => import('./AdminDashboard'))

function RouteFallback() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6" role="status" aria-label="Loading page">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="mt-4 h-36 w-full rounded-2xl" />
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Skeleton className="h-64 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl md:col-span-2" />
      </div>
    </div>
  )
}

function MatchRoute() {
  const { id } = useParams()
  const { user, logout } = useAuth()
  return id ? (
    <Suspense fallback={<RouteFallback />}>
      <MatchCentre matchId={id} user={user} logout={logout} />
    </Suspense>
  ) : (
    <Navigate to="/" replace />
  )
}

function AdminGate() {
  const { user, logout } = useAuth()
  return user?.role === 'ADMIN' ? (
    <Suspense fallback={<RouteFallback />}>
      <AdminDashboard
        currentUserId={user.id}
        currentUserName={user.name}
        onLogout={logout}
      />
    </Suspense>
  ) : (
    <Navigate to={user ? '/' : '/login'} replace />
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/matches/:id" element={<MatchRoute />} />
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/signup" element={<AuthPage mode="signup" />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/admin" element={<AdminGate />} />
            <Route path="/admin/*" element={<AdminGate />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  )
}
