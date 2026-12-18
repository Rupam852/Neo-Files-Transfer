import { useEffect } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './contexts/AuthContext'

import { ShieldAlert, LogOut, Wrench } from 'lucide-react'

// Layouts
import MainLayout from './layouts/MainLayout'
import DashboardLayout from './layouts/DashboardLayout'
import AdminLayout from './layouts/AdminLayout'

// Public Pages
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import AuthCallback from './pages/AuthCallback'
import AccessDeniedPage from './pages/AccessDeniedPage'
import FileNotFoundPage from './pages/FileNotFoundPage'
import DownloadPage from './pages/DownloadPage'
import VersionApiPage from './pages/VersionApiPage'
import PrivacyPolicyPage from './pages/PrivacyPolicyPage'
import TermsOfServicePage from './pages/TermsOfServicePage'

// Admin Pages
import AdminLoginPage from './pages/AdminLoginPage'
import AdminDashboardPage from './pages/AdminDashboardPage'

export function LoadingScreen({ label = 'Loading your workspace...' }) {
  return (
    <div className="min-h-screen bg-background flex overflow-hidden">
      {/* Sidebar Skeleton (lg+) */}
      <aside className="hidden lg:flex w-64 flex-col border-r border-border bg-card p-4 gap-4 flex-shrink-0">
        <div className="flex items-center gap-3 px-2 py-2">
          <div className="w-8 h-8 rounded-xl skeleton-shimmer" />
          <div className="h-4 w-24 rounded-md skeleton-shimmer" />
        </div>
        <div className="space-y-2 mt-2">
          {[1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} className="h-10 rounded-xl skeleton-shimmer" />
          ))}
        </div>
        <div className="mt-auto space-y-3 pt-4 border-t border-border">
          <div className="h-16 rounded-xl skeleton-shimmer" />
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full skeleton-shimmer" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3 w-24 rounded skeleton-shimmer" />
              <div className="h-2.5 w-32 rounded skeleton-shimmer" />
            </div>
          </div>
        </div>
      </aside>

      {/* Main Area Skeleton */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-border bg-card/85 px-4 lg:px-6 flex items-center justify-between">
          <div className="h-7 w-28 rounded-xl skeleton-shimmer" />
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-20 rounded-xl skeleton-shimmer" />
            <div className="h-9 w-16 rounded-xl skeleton-shimmer" />
            <div className="h-9 w-24 rounded-xl skeleton-shimmer" />
          </div>
        </header>

        <main className="p-4 lg:p-6 space-y-6">
          <div className="space-y-2">
            <div className="h-7 w-48 rounded-lg skeleton-shimmer" />
            <div className="h-4 w-72 max-w-full rounded skeleton-shimmer" />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="h-24 rounded-2xl border border-border bg-card p-4 flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl skeleton-shimmer flex-shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-5 w-14 rounded skeleton-shimmer" />
                  <div className="h-3 w-20 rounded skeleton-shimmer" />
                </div>
              </div>
            ))}
          </div>

          {/* Connected Cloud Storage Skeleton */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="h-5 w-44 rounded-md skeleton-shimmer" />
              <div className="h-4 w-24 rounded skeleton-shimmer" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[1, 2].map(i => (
                <div key={i} className="p-3.5 rounded-xl border border-border space-y-2.5">
                  <div className="flex justify-between">
                    <div className="h-4 w-28 rounded skeleton-shimmer" />
                    <div className="h-4 w-10 rounded skeleton-shimmer" />
                  </div>
                  <div className="h-1.5 w-full rounded-full skeleton-shimmer" />
                  <div className="flex justify-between">
                    <div className="h-3 w-20 rounded skeleton-shimmer" />
                    <div className="h-3 w-20 rounded skeleton-shimmer" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Actions Skeleton */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <div className="h-5 w-28 rounded-md skeleton-shimmer" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="h-24 rounded-xl border border-border p-4 flex flex-col items-center justify-center gap-2.5">
                  <div className="w-10 h-10 rounded-lg skeleton-shimmer" />
                  <div className="h-3.5 w-16 rounded skeleton-shimmer" />
                </div>
              ))}
            </div>
          </div>
          <p className="text-center text-xs text-muted-foreground pt-1">{label}</p>
        </main>
      </div>
    </div>
  )
}

export function AdminLoadingScreen() {
  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Admin Top Header Skeleton */}
      <header className="h-16 border-b border-border bg-card/85 px-4 sm:px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl skeleton-shimmer" />
          <div className="h-5 w-36 rounded-md skeleton-shimmer" />
        </div>
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl skeleton-shimmer" />
          <div className="h-9 w-28 rounded-xl skeleton-shimmer" />
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* 4 Admin Stat Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-24 rounded-2xl border border-border bg-card p-4 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl skeleton-shimmer flex-shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-5 w-14 rounded skeleton-shimmer" />
                <div className="h-3 w-24 rounded skeleton-shimmer" />
              </div>
            </div>
          ))}
        </div>

        {/* Admin Tab Pills + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} className="h-9 w-24 rounded-xl skeleton-shimmer" />
            ))}
          </div>
          <div className="h-10 w-64 rounded-xl skeleton-shimmer" />
        </div>

        {/* Admin Table Skeleton */}
        <div className="rounded-2xl border border-border bg-card p-4 divide-y divide-border/60">
          {[1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <div className="w-9 h-9 rounded-full skeleton-shimmer flex-shrink-0" />
                <div className="flex-1 space-y-1.5 max-w-xs">
                  <div className="h-3.5 w-40 rounded skeleton-shimmer" />
                  <div className="h-2.5 w-56 rounded skeleton-shimmer" />
                </div>
              </div>
              <div className="hidden md:block h-6 w-20 rounded-full skeleton-shimmer" />
              <div className="hidden sm:block h-6 w-16 rounded-full skeleton-shimmer" />
              <div className="flex gap-2">
                <div className="h-8 w-16 rounded-lg skeleton-shimmer" />
                <div className="h-8 w-8 rounded-lg skeleton-shimmer" />
              </div>
            </div>
          ))}
        </div>
        <p className="text-center text-xs text-muted-foreground">Loading admin console...</p>
      </main>
    </div>
  )
}

function TemporaryBlockScreen() {
  const { signOut } = useAuth()

  return (
    <div className="min-h-screen w-full bg-[#030712] text-gray-100 flex items-center justify-center p-4 sm:p-6 lg:p-8 font-['Plus_Jakarta_Sans'] relative overflow-hidden">
      {/* Import Premium Fonts */}
      <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />

      {/* Futuristic Background Light Glows */}
      <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-red-500/5 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-red-500/5 blur-[120px] pointer-events-none" />

      {/* Main Card */}
      <div className="w-full max-w-md bg-slate-950/80 backdrop-blur-3xl border border-red-500/10 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10 text-center space-y-6">
        <div className="w-16 h-16 bg-red-500/10 border border-red-500/20 rounded-2xl flex items-center justify-center mx-auto text-red-400">
          <ShieldAlert size={36} className="animate-pulse" />
        </div>
        
        <div className="space-y-2">
          <h2 className="text-2xl font-bold text-white font-['Space_Grotesk']">Account Temporarily Paused</h2>
          <p className="text-sm text-slate-400">
            Your access has been temporarily suspended by the administrator. Your files and data remain securely stored.
          </p>
          <div className="bg-red-500/5 border border-red-500/10 rounded-xl p-3 text-xs text-red-400 font-semibold mt-2">
            Please contact developer support.
          </div>
        </div>

        <button
          onClick={signOut}
          className="w-full bg-dark-500 hover:bg-dark-400 border border-dark-300 text-gray-200 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all duration-300 active:scale-[0.98]"
        >
          <LogOut size={18} /> Sign Out
        </button>
      </div>
    </div>
  )
}

function MaintenanceScreen() {
  return (
    <div className="min-h-screen w-full bg-[#030712] text-gray-100 flex items-center justify-center p-4 sm:p-6 lg:p-8 font-['Plus_Jakarta_Sans'] relative overflow-hidden">
      <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />

      <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-amber-500/5 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-amber-500/5 blur-[120px] pointer-events-none" />

      <div className="w-full max-w-md bg-slate-950/80 backdrop-blur-3xl border border-amber-500/10 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10 text-center space-y-6">
        <div className="w-16 h-16 bg-amber-500/10 border border-amber-500/20 rounded-2xl flex items-center justify-center mx-auto text-amber-400">
          <Wrench size={36} className="animate-bounce" />
        </div>
        
        <div className="space-y-2">
          <h2 className="text-2xl font-bold text-white font-['Space_Grotesk']">Under Scheduled Maintenance</h2>
          <p className="text-sm text-slate-400">
            We are currently performing routine upgrades on the platform. All data and files remain safely intact.
          </p>
          <div className="bg-amber-500/5 border border-amber-500/10 rounded-xl p-3 text-xs text-amber-400 font-semibold mt-2">
            The platform will be back online shortly.
          </div>
        </div>
      </div>
    </div>
  )
}

function hasStoredSupabaseSession() {
  try {
    return Object.keys(localStorage).some(k => k.startsWith('sb-') && k.endsWith('-auth-token'))
  } catch {
    return false
  }
}

function HomeRoute() {
  const { user, isAdmin, isPaused, isUnderMaintenance, loading } = useAuth()

  if (loading) {
    if (!hasStoredSupabaseSession()) return <LandingPage />
    return localStorage.getItem('neo_is_admin') === '1' ? <AdminLoadingScreen /> : <LoadingScreen />
  }

  if (!user) {
    return <LandingPage />
  }

  if (isAdmin) {
    return <AdminDashboardPage />
  }

  // Maintenance mode: admins bypass, regular users see maintenance screen
  if (isUnderMaintenance) {
    return <MaintenanceScreen />
  }

  if (isPaused) {
    return <TemporaryBlockScreen />
  }

  return <DashboardLayout />
}

export default function App() {
  const location = useLocation()
  const { isAdmin, isUnderMaintenance, loading } = useAuth()

  useEffect(() => {
    let timeout;
    const handleScroll = () => {
      document.documentElement.classList.add('is-scrolling');
      document.body.classList.add('is-scrolling');
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        document.documentElement.classList.remove('is-scrolling');
        document.body.classList.remove('is-scrolling');
      }, 1000);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      clearTimeout(timeout);
    };
  }, []);

  if (!loading && isUnderMaintenance && !isAdmin && !location.pathname.startsWith('/admin') && !location.pathname.startsWith('/download/')) {
    return <MaintenanceScreen />
  }

  return (
    <Routes>
      {/* Public Routes */}
      <Route path="/" element={<MainLayout />}>
        <Route index element={<HomeRoute />} />
        <Route path="dashboard" element={<HomeRoute />} />
        <Route path="dashboard/*" element={<HomeRoute />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="auth/callback" element={<AuthCallback />} />
        <Route path="privacy" element={<PrivacyPolicyPage />} />
        <Route path="terms" element={<TermsOfServicePage />} />
      </Route>

      {/* Admin Route */}
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<AdminLoginPage />} />
      </Route>

      {/* Download Routes */}
      <Route path="/download" element={<Navigate to="/" replace />} />
      <Route path="/download/:hash" element={<DownloadPage />} />

      {/* Version API Routes */}
      <Route path="/api/version/:key" element={<VersionApiPage />} />
      <Route path="/api/version" element={<VersionApiPage />} />

      {/* Error Pages */}
      <Route path="/access-denied" element={<AccessDeniedPage />} />
      <Route path="*" element={<FileNotFoundPage />} />
    </Routes>
  )

}
