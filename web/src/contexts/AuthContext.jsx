import { createContext, useContext, useEffect, useState, useRef } from 'react'
import { supabase } from '../services/supabase'

const AuthContext = createContext(null)

function getOrCreateWebSessionKey() {
  try {
    let key = localStorage.getItem('neo_device_session_key')
    if (!key) {
      key = `web_${crypto.randomUUID()}`
      localStorage.setItem('neo_device_session_key', key)
    }
    return key
  } catch {
    return `web_${Date.now()}`
  }
}

function getWebDeviceName() {
  try {
    const ua = navigator.userAgent || ''
    let browser = 'Web Browser'
    if (ua.includes('Edg/')) browser = 'Edge'
    else if (ua.includes('OPR/') || ua.includes('Opera')) browser = 'Opera'
    else if (ua.includes('Chrome/') && !ua.includes('Edg/')) browser = 'Chrome'
    else if (ua.includes('Firefox/')) browser = 'Firefox'
    else if (ua.includes('Safari/') && !ua.includes('Chrome/')) browser = 'Safari'

    let os = 'Desktop'
    if (ua.includes('Android')) os = 'Android Browser'
    else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS'
    else if (ua.includes('Windows')) os = 'Windows'
    else if (ua.includes('Mac OS')) os = 'macOS'
    else if (ua.includes('Linux')) os = 'Linux'

    return `${browser} on ${os}`
  } catch {
    return 'Web Browser'
  }
}

export function AuthProvider({ children }) {
  const currentSessionKey = useRef(getOrCreateWebSessionKey()).current
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [adminRecord, setAdminRecord] = useState(null)
  const [isPaused, setIsPaused] = useState(false)
  const [isUnderMaintenance, setIsUnderMaintenance] = useState(false)
  const [downloadsEnabled, setDownloadsEnabled] = useState(true)
  const [sharingEnabled, setSharingEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const loadingProfileRef = useRef(false)

  useEffect(() => {
    // Check active session on initial load (no idle auto-logout)
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session?.user) {
        setUser(session.user)

        const sessionTokens = {}
        if (session.provider_token) {
          sessionTokens.google_access_token = session.provider_token
          localStorage.setItem('google_provider_token', session.provider_token)
        }
        if (session.provider_refresh_token) {
          sessionTokens.google_refresh_token = session.provider_refresh_token
          localStorage.setItem('google_refresh_token', session.provider_refresh_token)
        }
        loadProfile(session.user, sessionTokens)
      } else {
        setLoading(false)
      }
    })

    // Listen for auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (session?.user) {
          setUser(session.user)
          const sessionTokens = {}
          if (session.provider_token) {
            sessionTokens.google_access_token = session.provider_token
            localStorage.setItem('google_provider_token', session.provider_token)
          }
          if (session.provider_refresh_token) {
            sessionTokens.google_refresh_token = session.provider_refresh_token
            localStorage.setItem('google_refresh_token', session.provider_refresh_token)
          }
          const isFresh = event === 'SIGNED_IN'
          loadProfile(session.user, sessionTokens, isFresh)
        } else {
          try {
            localStorage.removeItem('google_provider_token')
            localStorage.removeItem('google_refresh_token')
          } catch (e) {}
          setUser(null)
          setProfile(null)
          setIsAdmin(false)
          setAdminRecord(null)
          setIsUnderMaintenance(false)
          setLoading(false)
        }
      }
    )

    return () => subscription.unsubscribe()
  }, [])

  // Multi-device session registration, heartbeat, and remote logout listener
  useEffect(() => {
    if (!user?.id) return
    let active = true
    let registered = false

    const upsertSession = async () => {
      try {
        const { error } = await supabase.from('user_sessions').upsert(
          {
            user_id: user.id,
            session_key: currentSessionKey,
            platform: 'web',
            device_name: getWebDeviceName(),
            last_active_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,session_key' }
        )
        if (!error) registered = true
      } catch (_) {}
    }

    const verifySessionStillActive = async () => {
      if (!active || !registered) return
      try {
        const { data, error } = await supabase
          .from('user_sessions')
          .select('id')
          .eq('user_id', user.id)
          .eq('session_key', currentSessionKey)
          .maybeSingle()
        if (!error && !data && active) {
          await signOut()
        }
      } catch (_) {}
    }

    upsertSession()
    const heartbeat = setInterval(upsertSession, 5 * 60 * 1000)
    const verifyInterval = setInterval(verifySessionStillActive, 6000)
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        verifySessionStillActive()
      }
    }
    window.addEventListener('focus', onFocusOrVisible)
    document.addEventListener('visibilitychange', onFocusOrVisible)

    const sessionChannel = supabase
      .channel(`user-session-revoke-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'user_sessions',
        },
        (payload) => {
          if (payload.old?.session_key === currentSessionKey) {
            signOut()
          } else {
            verifySessionStillActive()
          }
        }
      )
      .subscribe()

    return () => {
      active = false
      clearInterval(heartbeat)
      clearInterval(verifyInterval)
      window.removeEventListener('focus', onFocusOrVisible)
      document.removeEventListener('visibilitychange', onFocusOrVisible)
      supabase.removeChannel(sessionChannel)
    }
  }, [user?.id])

  // Realtime listeners for Admins and Approved Users
  useEffect(() => {
    if (!user) return

    // Subscribe to realtime updates for the current user's entry in the admins table
    const adminChannel = supabase
      .channel(`admin-status-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'admins',
          filter: `user_id=eq.${user.id}`,
        },
        async (payload) => {
          console.log('Realtime admin status change:', payload)
          await loadProfile(user)
        }
      )
      .subscribe()

    // Subscribe to realtime updates for the current user's entry in the approved_users table
    const approvedChannel = supabase
      .channel(`approved-status-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'approved_users',
        },
        async (payload) => {
          console.log('Realtime approved user update:', payload)
          const targetEmail = user.email.toLowerCase()
          if (payload.eventType === 'DELETE') {
            const oldEmail = payload.old?.email?.toLowerCase()
            if (oldEmail === targetEmail) {
              await signOut()
            }
          } else if (payload.new) {
            const newEmail = payload.new.email?.toLowerCase()
            if (newEmail === targetEmail) {
              setIsPaused(payload.new.is_paused || false)
            }
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(adminChannel)
      supabase.removeChannel(approvedChannel)
    }
  }, [user])

  // Fetch system settings on initial app mount
  const fetchSystemSettings = async () => {
    try {
      const { data } = await supabase.from('system_settings').select('key, value')
      if (data) {
        const maintenance = data.find(s => s.key === 'maintenance_mode')?.value || false
        setIsUnderMaintenance(maintenance)
        const downloads = data.find(s => s.key === 'downloads_enabled')?.value !== false
        setDownloadsEnabled(downloads)
        const sharing = data.find(s => s.key === 'sharing_enabled')?.value !== false
        setSharingEnabled(sharing)
      }
    } catch (e) {
      console.error('Failed to fetch system settings:', e)
    }
  }

  // Realtime listener for system_settings (maintenance mode & downloads & sharing) - active for all visitors & users
  useEffect(() => {
    fetchSystemSettings()

    const settingsChannel = supabase
      .channel('auth-settings-maintenance-global')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'system_settings' },
        async () => {
          await fetchSystemSettings()
        }
      )
      .subscribe()

    return () => supabase.removeChannel(settingsChannel)
  }, [])

  async function loadProfile(authUser, sessionTokens = {}, isFreshSignIn = false) {
    if (loadingProfileRef.current) {
      console.log('Ignore concurrent loadProfile call')
      return
    }
    loadingProfileRef.current = true
    try {
      // Load user profile
      let { data: profileData, error: profileError } = await supabase
        .from('user_profiles')
        .select('*')
        .eq('id', authUser.id)
        .maybeSingle()

      if (!profileData) {
        // Create profile on the fly if missing
        const newProfile = {
          id: authUser.id,
          email: authUser.email,
          name: authUser.user_metadata?.full_name || authUser.user_metadata?.name || '',
          avatar_url: authUser.user_metadata?.avatar_url || '',
        }

        const { data: insertedData, error: insertError } = await supabase
          .from('user_profiles')
          .insert(newProfile)
          .select()
          .maybeSingle()

        if (!insertError && insertedData) {
          profileData = insertedData
        } else {
          profileData = { ...newProfile, is_folder_verified: false }
        }
      }

      setProfile(profileData)

      // Check if user is admin
      const { data: adminData } = await supabase
        .from('admins')
        .select('*')
        .eq('user_id', authUser.id)
        .maybeSingle()

      const isUserAdmin = !!adminData
      setIsAdmin(isUserAdmin)
      try {
        localStorage.setItem('neo_is_admin', isUserAdmin ? '1' : '0')
      } catch (_) {}
      setAdminRecord(adminData)

      // Fetch maintenance mode setting
      try {
        const { data: settingsData } = await supabase.from('system_settings').select('key, value')
        const maintenance = settingsData?.find(s => s.key === 'maintenance_mode')?.value || false
        setIsUnderMaintenance(maintenance)
        const downloads = settingsData?.find(s => s.key === 'downloads_enabled')?.value !== false
        setDownloadsEnabled(downloads)
        const sharing = settingsData?.find(s => s.key === 'sharing_enabled')?.value !== false
        setSharingEnabled(sharing)
      } catch (e) {
        console.error('Failed to fetch settings:', e)
      }

      // If the user is not an admin, ensure they exist in approved_users (open signup) and check pause state
      if (!isUserAdmin) {
        let { data: approvedData } = await supabase
          .from('approved_users')
          .select('id, is_paused')
          .eq('email', authUser.email.toLowerCase())
          .maybeSingle()

        if (!approvedData) {
          try {
            const { data: { session } } = await supabase.auth.getSession()
            if (session?.access_token) {
              const proxyUrl = (import.meta.env.VITE_PROXY_URL || 'https://api.neofilestransfer.site').replace(/\/$/, '')
              const ensureRes = await fetch(`${proxyUrl}/auth/ensure-user`, {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${session.access_token}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  name: authUser.user_metadata?.full_name || authUser.user_metadata?.name || '',
                }),
              })
              if (ensureRes.ok) {
                const ensured = await ensureRes.json()
                approvedData = { id: 'ensured', is_paused: Boolean(ensured.is_paused) }
              }
            }
          } catch (e) {
            console.error('Failed to auto-register user:', e)
          }
        }

        if (!approvedData) {
          await supabase.auth.signOut({ scope: 'local' })
          setUser(null)
          setProfile(null)
          setIsAdmin(false)
          setIsPaused(false)
          return
        }
        setIsPaused(approvedData.is_paused || false)
      } else {
        setIsPaused(false)
      }
    } catch (err) {
      console.error('Error loading profile:', err)
    } finally {
      loadingProfileRef.current = false
      setLoading(false)
    }
  }

  async function signInWithGoogle(forceConsent = false) {
    const queryParams = { access_type: 'offline' }
    if (forceConsent) {
      queryParams.prompt = 'consent select_account'
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        scopes: 'https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email',
        queryParams
      }
    })
    if (error) throw error
  }

  async function signOut() {
    try {
      if (user?.id) {
        await supabase
          .from('user_sessions')
          .delete()
          .eq('user_id', user.id)
          .eq('session_key', currentSessionKey)
      }
    } catch (_) {}
    try {
      localStorage.removeItem('google_provider_token')
      localStorage.removeItem('google_refresh_token')
      localStorage.removeItem('neo_is_admin')
    } catch (e) {}

    await supabase.auth.signOut({ scope: 'local' })
    setUser(null)
    setProfile(null)
    setIsAdmin(false)
    setAdminRecord(null)
    setIsPaused(false)
    setIsUnderMaintenance(false)
    setDownloadsEnabled(true)
    setSharingEnabled(true)
  }

  async function refreshProfile() {
    if (user) {
      await loadProfile(user)
    }
  }

  return (
    <AuthContext.Provider value={{
      user,
      profile,
      isAdmin,
      adminRecord,
      isPaused,
      isUnderMaintenance,
      downloadsEnabled,
      sharingEnabled,
      loading,
      currentSessionKey,
      signInWithGoogle,
      signOut,
      refreshProfile,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return context
}
