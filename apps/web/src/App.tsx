import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout.tsx'
import { AuthProvider, useAuth } from './lib/auth.tsx'
import { DevicePage } from './pages/DevicePage.tsx'
import { DownloadPage } from './pages/DownloadPage.tsx'
import { InboxPage } from './pages/InboxPage.tsx'
import { IntegrationsPage } from './pages/IntegrationsPage.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { PostsPage } from './pages/PostsPage.tsx'
import { ReposPage } from './pages/ReposPage.tsx'
import { SettingsPage } from './pages/SettingsPage.tsx'

const LandingPage = lazy(() => import('./pages/LandingPage.tsx'))
const DraftDetailPage = lazy(() => import('./pages/DraftDetailPage.tsx'))
const PricingPage = lazy(() => import('./pages/PricingPage.tsx'))

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth()
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-sm text-zinc-400">
        Loading...
      </div>
    )
  }
  if (!session) {
    return <Navigate to="/login" replace />
  }
  return <>{children}</>
}

function AuthAwareHome() {
  const { session, loading } = useAuth()
  if (loading)
    return (
      <div
        className="min-h-dvh bg-[var(--background)]"
        role="status"
        aria-label="Loading application"
        aria-live="polite"
      />
    )
  if (!session) {
    return (
      <Suspense fallback={<div className="min-h-dvh bg-[var(--background)]" />}>
        <LandingPage />
      </Suspense>
    )
  }
  return (
    <RequireAuth>
      <Layout>
        <InboxPage />
      </Layout>
    </RequireAuth>
  )
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/device" element={<DevicePage />} />
          <Route path="/" element={<AuthAwareHome />} />
          <Route
            path="/pricing"
            element={
              <Suspense fallback={<div className="min-h-dvh bg-[var(--background)]" />}>
                <PricingPage />
              </Suspense>
            }
          />
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route
              path="/drafts/:id"
              element={
                <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-zinc-900" />}>
                  <DraftDetailPage />
                </Suspense>
              }
            />
            <Route path="/posts" element={<PostsPage />} />
            <Route path="/repos" element={<ReposPage />} />
            <Route path="/integrations" element={<IntegrationsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/download" element={<DownloadPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
