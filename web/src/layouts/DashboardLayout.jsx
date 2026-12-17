import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import {
  LayoutDashboard,
  Files,
  Share2,
  Settings,
  LogOut,
  Menu,
  X,
  Upload,
  ChevronDown,
  HardDrive,
  Search,
  Bell,
  Trash2,
} from 'lucide-react'
import { useState, useRef, useEffect } from 'react'
import { supabase } from '../services/supabase'
import { formatFileSize } from '../utils/helpers'

// Import Dashboard Pages directly for State-based rendering
import DashboardPage from '../pages/DashboardPage'
import FilesPage from '../pages/FilesPage'
import SharedFilesPage from '../pages/SharedFilesPage'
import SettingsPage from '../pages/SettingsPage'
import VersionPage from '../pages/VersionPage'
import NotificationsPage from '../pages/NotificationsPage'
import NotificationBell from '../components/NotificationBell'
import ThemeToggle from '../components/ThemeToggle'
import LogoutConfirmModal from '../components/LogoutConfirmModal'
import CommandPalette from '../components/CommandPalette'

const navItems = [
  { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { id: 'files', icon: Files, label: 'Files' },
  { id: 'shared', icon: Share2, label: 'Shared Files' },
  { id: 'trash', icon: Trash2, label: 'Recycle Bin' },
  { id: 'notifications', icon: Bell, label: 'Notifications' },
  { id: 'settings', icon: Settings, label: 'Settings' },
]

export default function DashboardLayout() {
  const { user, profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const [unreadNotifications, setUnreadNotifications] = useState(0)
  const [storageSummary, setStorageSummary] = useState({ used: 0, max: 0, count: 0, provider: '' })

  useEffect(() => {
    if (!user?.id) return
    let active = true
    const loadUnread = async () => {
      try {
        const { count } = await supabase
          .from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .eq('is_read', false)
        if (active && typeof count === 'number') setUnreadNotifications(count)
      } catch (_) {}
    }
    loadUnread()

    const channel = supabase
      .channel(`sidebar-notif-count-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        () => loadUnread()
      )
      .subscribe()

    const onSync = (e) => {
      if (typeof e?.detail?.unreadCount === 'number') {
        setUnreadNotifications(e.detail.unreadCount)
      } else {
        loadUnread()
      }
    }
    window.addEventListener('neo-notifications-updated', onSync)

    return () => {
      active = false
      supabase.removeChannel(channel)
      window.removeEventListener('neo-notifications-updated', onSync)
    }
  }, [user?.id])

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandOpen(prev => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!user?.id) return
    let active = true
    const loadStorage = async () => {
      try {
        const { data } = await supabase
          .from('storage_nodes')
          .select('used_bytes, max_bytes, endpoint')
          .eq('owner_user_id', user.id)
          .eq('is_active', true)
        if (!active || !data) return
        const used = data.reduce((s, n) => s + (Number(n.used_bytes) || 0), 0)
        const max = data.reduce((s, n) => s + (Number(n.max_bytes) || 0), 0)
        const hasR2 = data.some(n => /\.r2\.cloudflarestorage\.com/i.test(n.endpoint || ''))
        const hasB2 = data.some(n => !/\.r2\.cloudflarestorage\.com/i.test(n.endpoint || ''))
        const provider = data.length === 0 ? '' : hasR2 && hasB2 ? 'B2 + R2' : hasR2 ? 'R2' : 'B2'
        setStorageSummary({ used, max, count: data.length, provider })
      } catch (_) {}
    }
    loadStorage()
    return () => { active = false }
  }, [user?.id])
  const profileRef = useRef(null)

  const getTabFromPath = () => {
    try {
      const path = window.location.pathname.toLowerCase()
      if (path.includes('/settings')) return 'settings'
      if (path.includes('/notifications')) return 'notifications'
      if (path.includes('/trash') || path.includes('/recycle-bin')) return 'trash'
      if (path.includes('/shared')) return 'shared'
      if (path.includes('/versions')) return 'versions'
      if (path.includes('/files')) return 'files'
      if (path.includes('/dashboard')) return 'dashboard'
    } catch (e) {}
    return null
  }

  const [currentTab, setCurrentTab] = useState(() => {
    try {
      const pathTab = getTabFromPath()
      if (pathTab) return pathTab
      return localStorage.getItem('activeTab') || 'dashboard'
    } catch (e) {
      return 'dashboard'
    }
  })
  const [selectedFileId, setSelectedFileId] = useState(() => {
    try {
      return localStorage.getItem('activeFileId') || null
    } catch (e) {
      return null
    }
  })

  const mainRef = useRef(null)
  const tabScrollPositions = useRef({})

  const navigateTab = (tab, fileId = null, push = true) => {
    // Save current scroll position before leaving tab
    if (mainRef.current) {
      tabScrollPositions.current[currentTab] = mainRef.current.scrollTop
    }
    setCurrentTab(tab)
    setSelectedFileId(fileId)
    const targetUrl = tab === 'dashboard' ? '/dashboard' : `/dashboard/${tab}`
    try {
      localStorage.setItem('activeTab', tab)
      if (fileId) {
        localStorage.setItem('activeFileId', fileId)
      } else {
        localStorage.removeItem('activeFileId')
      }
      if (push && window.history?.pushState) {
        window.history.pushState({ tab, fileId }, '', targetUrl)
      }
    } catch (e) {
      console.error('History API error:', e)
    }
  }

  // Restore scroll position when switching tabs
  useEffect(() => {
    if (mainRef.current) {
      const savedPos = tabScrollPositions.current[currentTab] || 0
      const timer = setTimeout(() => {
        if (mainRef.current) {
          mainRef.current.scrollTop = savedPos
        }
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [currentTab])

  useEffect(() => {
    // Restore and setup initial history state on mount
    try {
      const currentState = window.history.state
      const pathTab = getTabFromPath()
      const initialTab = (currentState && currentState.tab) || pathTab || localStorage.getItem('activeTab') || 'dashboard'
      const initialFileId = (currentState && currentState.fileId) || localStorage.getItem('activeFileId') || null
      const targetUrl = initialTab === 'dashboard' ? '/dashboard' : `/dashboard/${initialTab}`

      setCurrentTab(initialTab)
      setSelectedFileId(initialFileId)
      localStorage.setItem('activeTab', initialTab)
      if (initialFileId) {
        localStorage.setItem('activeFileId', initialFileId)
      }

      if (window.history?.replaceState) {
        window.history.replaceState({ tab: initialTab, fileId: initialFileId }, '', targetUrl)
      }
    } catch (e) {
      console.error('History API error on mount:', e)
    }

    const handlePopState = (event) => {
      const pathTab = getTabFromPath()
      if (event.state && event.state.tab) {
        setCurrentTab(event.state.tab)
        setSelectedFileId(event.state.fileId || null)
        try {
          localStorage.setItem('activeTab', event.state.tab)
          if (event.state.fileId) {
            localStorage.setItem('activeFileId', event.state.fileId)
          } else {
            localStorage.removeItem('activeFileId')
          }
        } catch (e) {}
      } else if (pathTab) {
        setCurrentTab(pathTab)
        setSelectedFileId(null)
      } else {
        setCurrentTab('dashboard')
        setSelectedFileId(null)
        try {
          localStorage.setItem('activeTab', 'dashboard')
          localStorage.removeItem('activeFileId')
        } catch (e) {}
      }
    }

    function handleClick(e) {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileOpen(false)
      }
    }

    window.addEventListener('popstate', handlePopState)
    document.addEventListener('mousedown', handleClick)
    return () => {
      window.removeEventListener('popstate', handlePopState)
      document.removeEventListener('mousedown', handleClick)
    }
  }, [])

  function handleSignOut() {
    setShowLogoutConfirm(true)
    setProfileOpen(false)
  }

  async function confirmSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  function handleUploadClick() {
    navigateTab('files')
    window.dispatchEvent(new CustomEvent('trigger-upload'))
  }

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-dark-800 flex overflow-x-clip">
      {/* Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`
        fixed lg:sticky lg:top-0 inset-y-0 left-0 z-40 w-64 h-screen flex flex-col bg-dark-700 border-r border-dark-400 flex-shrink-0
        transform transition-transform duration-200 ease-in-out
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        {/* Logo */}
        <div 
          onClick={() => navigateTab('dashboard')}
          className="h-16 flex items-center gap-3 px-6 border-b border-dark-400 cursor-pointer hover:bg-dark-600/50 transition-colors"
        >
          <img 
            src="/favicon.png" 
            alt="Neo Files Logo" 
            className="w-8 h-8 object-contain"
          />
          <span className="font-semibold text-foreground">Neo Files</span>
          <button
            className="ml-auto lg:hidden text-muted-foreground hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation()
              setSidebarOpen(false)
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Nav */}
        <nav className="p-3.5 space-y-1.5 flex-1 overflow-y-auto">
          {navItems.map(item => (
            <button
              key={item.id}
              onClick={() => {
                navigateTab(item.id)
                setSidebarOpen(false)
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-xl text-[15px] font-medium transition-all ${
                currentTab === item.id
                  ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/20'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <span className="flex items-center gap-3.5">
                <item.icon size={20} />
                {item.label}
              </span>
              {item.id === 'notifications' && unreadNotifications > 0 && (
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  currentTab === item.id
                    ? 'bg-white/20 text-white'
                    : 'bg-rose-500/15 text-rose-400 border border-rose-500/25'
                }`}>
                  {unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              )}
            </button>
          ))}
        </nav>

        {/* Bottom Storage Quota Mini-Bar + User Info */}
        <div className="mt-auto p-4 border-t border-border space-y-3.5 bg-card/60 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => {
              navigate('/dashboard/settings?tab=b2')
              navigateTab('settings', null, false)
              setSidebarOpen(false)
            }}
            className="w-full text-left p-3 rounded-xl bg-muted/60 hover:bg-muted border border-border transition-colors space-y-2"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <HardDrive size={13} className="text-primary" />
                {storageSummary.count > 0 ? `Storage (${storageSummary.provider})` : 'No Bucket'}
              </span>
              <span className="text-[11px] text-muted-foreground font-medium">
                {storageSummary.max > 0
                  ? `${Math.min(100, Math.round((storageSummary.used / storageSummary.max) * 100))}%`
                  : 'Setup'}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all duration-300"
                style={{
                  width: `${storageSummary.max > 0 ? Math.min(100, Math.round((storageSummary.used / storageSummary.max) * 100)) : 0}%`,
                }}
              />
            </div>
            <p className="text-[11px] text-muted-foreground truncate">
              {storageSummary.count > 0
                ? `${formatFileSize(storageSummary.used)} of ${formatFileSize(storageSummary.max)} used`
                : 'Connect B2 or R2 in Settings'}
            </p>
          </button>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <img
                src={profile?.avatar_url || '/favicon.svg'}
                alt="Avatar"
                className="w-8 h-8 rounded-full object-cover ring-2 ring-border flex-shrink-0"
              />
              <p className="text-sm font-medium text-foreground truncate flex-1 min-w-0">
                {profile?.name || 'User'}
              </p>
              <button
                onClick={handleSignOut}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors flex-shrink-0"
                title="Sign Out"
              >
                <LogOut size={16} />
              </button>
            </div>
            <p
              title={profile?.email || ''}
              className="text-[11px] text-muted-foreground truncate pl-0.5"
            >
              {profile?.email || ''}
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 lg:h-screen lg:overflow-y-auto">
        {/* Sticky Glass Top Header */}
        <header className="sticky top-0 z-30 h-16 bg-card/85 backdrop-blur-xl border-b border-border flex items-center justify-between gap-3 px-4 lg:px-6">
          {/* Left: Mobile Menu + Page Breadcrumb */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              className="lg:hidden p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent hover:border-border transition-colors"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={20} />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => navigateTab('dashboard')}
                className="hidden sm:inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                Console
              </button>
              <span className="hidden sm:inline text-muted-foreground/50 text-xs">/</span>
              {(() => {
                const activeNav = navItems.find(n => n.id === currentTab)
                const ActiveIcon = activeNav?.icon || Files
                const title = currentTab === 'shared'
                  ? 'Shared Files'
                  : currentTab === 'trash'
                    ? 'Recycle Bin'
                    : currentTab === 'versions'
                      ? 'File Versions'
                      : currentTab
                return (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-primary/10 text-primary border border-primary/20 text-xs sm:text-sm font-semibold capitalize font-['Space_Grotesk'] truncate">
                    <ActiveIcon size={14} className="flex-shrink-0" />
                    <span className="truncate">{title}</span>
                  </span>
                )
              })()}
            </div>
          </div>

          {/* Center: Command Search Bar (md+, Dashboard only) */}
          {currentTab === 'dashboard' && (
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="hidden md:flex items-center justify-between gap-3 w-56 lg:w-72 px-3 py-1.5 rounded-xl bg-muted/60 hover:bg-muted border border-border text-xs text-muted-foreground hover:text-foreground transition-all"
              title="Quick Search (Ctrl+K)"
            >
              <span className="flex items-center gap-2 truncate">
                <Search size={14} className="flex-shrink-0" />
                <span className="truncate">Search files, tags...</span>
              </span>
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded-md bg-card border border-border flex-shrink-0">Ctrl+K</kbd>
            </button>
          )}

          {/* Right: Upload + Utility Cluster + Profile Pill */}
          <div className="flex items-center gap-2 sm:gap-2.5">

            {currentTab === 'dashboard' && (
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                className="md:hidden p-2 rounded-xl bg-muted/60 hover:bg-muted border border-border text-muted-foreground hover:text-foreground transition-colors"
                title="Quick Search (Ctrl+K)"
              >
                <Search size={16} />
              </button>
            )}

            {!['files', 'trash', 'versions'].includes(currentTab) && (
              <button
                onClick={handleUploadClick}
                className="btn-primary flex items-center gap-1.5 text-xs sm:text-sm py-2 px-3 sm:px-4 rounded-xl shadow-sm shadow-primary/20"
              >
                <Upload size={15} />
                <span className="hidden sm:inline">Upload</span>
              </button>
            )}

            {/* Notification + Theme Pill Group */}
            <div className="flex items-center gap-0.5 px-1 py-0.5 rounded-xl bg-muted/50 border border-border">
              <NotificationBell onViewAll={() => navigateTab('notifications')} />
              <ThemeToggle />
            </div>

            {/* Profile Pill */}
            <div className="relative" ref={profileRef}>
              <button
                onClick={() => setProfileOpen(!profileOpen)}
                className="flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-xl bg-muted/40 hover:bg-muted border border-border transition-colors"
              >
                <img
                  src={profile?.avatar_url || '/favicon.svg'}
                  alt="Avatar"
                  className="w-7 h-7 rounded-lg object-cover"
                />
                <span className="hidden lg:inline text-xs font-semibold text-foreground max-w-[90px] truncate">
                  {profile?.name?.split(' ')[0] || 'Account'}
                </span>
                <ChevronDown size={14} className="text-muted-foreground" />
              </button>
              {profileOpen && (
                <div className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] bg-card rounded-xl shadow-xl border border-border py-1.5 z-50">
                  <div className="px-4 py-2.5 border-b border-border">
                    <p className="text-sm font-semibold text-foreground truncate">{profile?.name}</p>
                    <p className="text-xs text-muted-foreground break-all leading-snug mt-0.5">{profile?.email}</p>
                  </div>
                  <button
                    onClick={() => {
                      navigateTab('settings')
                      setProfileOpen(false)
                    }}
                    className="flex items-center gap-2 px-4 py-2 text-sm text-foreground/90 hover:bg-dark-500 w-full text-left"
                  >
                    <Settings size={16} /> Settings
                  </button>
                  <button
                    onClick={handleSignOut}
                    className="flex items-center gap-2 px-4 py-2 text-sm text-red-400 hover:bg-dark-500 w-full text-left"
                  >
                    <LogOut size={16} /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main ref={mainRef} className="flex-1 p-4 lg:p-6 overflow-auto">
          {currentTab === 'dashboard' && <DashboardPage onNavigate={(tab) => navigateTab(tab)} />}
          {currentTab === 'files' && <FilesPage key="files" initialViewMode="files" onViewVersions={(fileId) => navigateTab('versions', fileId)} />}
          {currentTab === 'trash' && <FilesPage key="trash" initialViewMode="trash" onViewVersions={(fileId) => navigateTab('versions', fileId)} />}
          {currentTab === 'shared' && <SharedFilesPage />}
          {currentTab === 'notifications' && <NotificationsPage />}
          {currentTab === 'settings' && <SettingsPage />}
          {currentTab === 'versions' && <VersionPage fileId={selectedFileId} onBack={() => navigateTab('files')} />}
        </main>
      </div>

      {/* Sign Out Confirmation Modal */}
      <LogoutConfirmModal
        isOpen={showLogoutConfirm}
        onClose={() => setShowLogoutConfirm(false)}
        onConfirm={confirmSignOut}
      />

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onNavigate={(tab, fileId, customUrl) => {
          if (customUrl) {
            navigate(customUrl)
            navigateTab(tab, fileId, false)
          } else {
            navigateTab(tab, fileId)
          }
        }}
      />
    </div>
  )
}
