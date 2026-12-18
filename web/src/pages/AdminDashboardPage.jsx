import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { useAuth } from '../contexts/AuthContext'
import toast from 'react-hot-toast'
import {
  Search, Check, X, Trash2, Phone, Mail,
  LogOut, Users, UserCheck, Clock, ShieldCheck,
  Settings, Activity, Pause, Play, Bell, Send,
  Radio, Smartphone, AlertTriangle, Sparkles,
  Link2, Download, ExternalLink, ShieldOff,
} from 'lucide-react'
import { formatDate, formatFileSize, generateShareUrl } from '../utils/helpers'
import ThemeToggle from '../components/ThemeToggle'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import LogoutConfirmModal from '../components/LogoutConfirmModal'

export default function AdminDashboardPage() {
  const { profile, adminRecord, signOut } = useAuth()
  const navigate = useNavigate()
  const [pendingUsers, setPendingUsers] = useState([])
  const [approvedUsers, setApprovedUsers] = useState([])
  const [adminsList, setAdminsList] = useState([])
  const [activeTab, setActiveTab] = useState('approved')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [systemSettings, setSystemSettings] = useState({})
  const [newAdminEmail, setNewAdminEmail] = useState('')
  const [addingAdmin, setAddingAdmin] = useState(false)
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
  const [confirmAction, setConfirmAction] = useState(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [userFilter, setUserFilter] = useState('all')
  const [storageNodes, setStorageNodes] = useState([])
  const [userEmailToId, setUserEmailToId] = useState(new Map())
  const [publicLinks, setPublicLinks] = useState([])
  const [blockedExtInput, setBlockedExtInput] = useState('exe, bat, cmd, sh, ps1, msi, vbs, scr, pif, com')
  const [savingBlockedExt, setSavingBlockedExt] = useState(false)

  // Broadcast & Push Notification State
  const [broadcastTitle, setBroadcastTitle] = useState('')
  const [broadcastBody, setBroadcastBody] = useState('')
  const [broadcastTargetType, setBroadcastTargetType] = useState('topic') // 'topic' | 'user'
  const [broadcastTopic, setBroadcastTopic] = useState('all_users') // 'all_users' | 'app_updates'
  const [broadcastUserId, setBroadcastUserId] = useState('')
  const [sendingBroadcast, setSendingBroadcast] = useState(false)

  useBodyScrollLock(showLogoutConfirm || Boolean(confirmAction))

  const navigateTab = (tab, push = true) => {
    setActiveTab(tab)
    try {
      if (push && window.history?.pushState) {
        window.history.pushState({ adminTab: tab }, '')
      }
    } catch (e) {
      console.error('History API error:', e)
    }
  }

  useEffect(() => {
    // Set initial history state on mount
    try {
      if (window.history?.replaceState) {
        window.history.replaceState({ adminTab: activeTab }, '')
      }
    } catch (e) {
      console.error('History API error on mount:', e)
    }

    const handlePopState = (event) => {
      if (event.state && event.state.adminTab) {
        setActiveTab(event.state.adminTab)
      } else {
        setActiveTab('approved')
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    fetchData(true)

    // Subscribe to realtime updates for pending_registrations
    const pendingChannel = supabase
      .channel('pending-registrations-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pending_registrations' },
        () => {
          fetchData(false)
        }
      )
      .subscribe()

    // Subscribe to realtime updates for approved_users
    const approvedChannel = supabase
      .channel('approved-users-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'approved_users' },
        () => {
          fetchData(false)
        }
      )
      .subscribe()

    // Subscribe to realtime updates for system_settings
    const settingsChannel = supabase
      .channel('system-settings-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'system_settings' },
        async () => {
          try {
            const { data } = await supabase.from('system_settings').select('*')
            const settings = {}
            data?.forEach(s => { settings[s.key] = s.value })
            setSystemSettings(settings)
          } catch (e) {
            console.error('Failed to sync settings:', e)
          }
        }
      )
      .subscribe()

    // Subscribe to realtime updates for admins
    const adminsChannel = supabase
      .channel('admins-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admins' },
        () => {
          fetchData(false)
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(pendingChannel)
      supabase.removeChannel(approvedChannel)
      supabase.removeChannel(settingsChannel)
      supabase.removeChannel(adminsChannel)
    }
  }, [])

  async function fetchData(showSpinner = false) {
    if (showSpinner) setLoading(true)
    try {
      // Background auto-cleanup of activity logs older than 7 days
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
      supabase.from('activity_logs').delete().lt('created_at', sevenDaysAgo).then(() => {}).catch(() => {})
      supabase.from('admin_activity_logs').delete().lt('created_at', sevenDaysAgo).then(() => {}).catch(() => {})

      const [pendingRes, approvedRes, settingsRes, adminsRes, profilesRes] = await Promise.all([
        supabase.from('pending_registrations').select('*').order('submitted_at', { ascending: false }),
        supabase.from('approved_users').select('*').order('approved_at', { ascending: false }),
        supabase.from('system_settings').select('*'),
        supabase.from('admins').select('*'),
        supabase.from('user_profiles').select('id, avatar_url'),
      ])
      setPendingUsers(pendingRes.data || [])
      setApprovedUsers(approvedRes.data || [])
      
      const profiles = profilesRes.data || []
      const profileMap = new Map(profiles.map(p => [p.id, p.avatar_url]))
      const adminsWithAvatars = (adminsRes.data || []).map(admin => ({
        ...admin,
        avatar_url: profileMap.get(admin.user_id) || ''
      }))
      setAdminsList(adminsWithAvatars)

      const settings = {}
      settingsRes.data?.forEach(s => { settings[s.key] = s.value })
      setSystemSettings(settings)
      if (Array.isArray(settings.blocked_extensions)) {
        setBlockedExtInput(settings.blocked_extensions.join(', '))
      }

      // Fetch global overview (storage nodes, user IDs, public share links) via proxy
      try {
        const { data: { session } } = await supabase.auth.getSession()
        const token = session?.access_token
        if (token) {
          const proxyUrl = (import.meta.env.VITE_PROXY_URL || 'https://api.neofilestransfer.site').replace(/\/$/, '')
          const ovRes = await fetch(`${proxyUrl}/admin/overview`, {
            headers: { 'Authorization': `Bearer ${token}` },
          })
          if (ovRes.ok) {
            const ov = await ovRes.json()
            setStorageNodes(ov.storage_nodes || [])
            const emailMap = new Map()
            ;(ov.profiles || []).forEach(p => {
              if (p.email) emailMap.set(p.email.toLowerCase(), p.id)
            })
            setUserEmailToId(emailMap)
            setPublicLinks(ov.public_links || [])
          }
        }
      } catch (ovErr) {
        console.warn('Admin overview fetch warning:', ovErr)
      }
    } catch (err) {
      console.error(err)
    } finally {
      if (showSpinner) setLoading(false)
    }
  }

  async function sendStatusEmail(email, action) {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        console.warn('No active session found, cannot send status email')
        return
      }
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mail-service/notify-user`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ email, action }),
        }
      )
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        console.error('Failed to send email notification:', errData.error || response.statusText)
      }
    } catch (err) {
      console.error('Error calling mail-service notify-user:', err)
    }
  }

  async function approveUser(user) {
    try {
      // Add to approved_users
      const { error: insertError } = await supabase.from('approved_users').insert({
        email: user.email,
        approved_by: profile?.id,
      })
      if (insertError) throw insertError

      // Update pending status
      await supabase
        .from('pending_registrations')
        .update({ status: 'approved' })
        .eq('id', user.id)

      // Log admin activity
      await supabase.from('admin_activity_logs').insert({
        admin_id: profile?.id,
        action: 'user_approval',
        details: `Approved user: ${user.email}`,
      })

      // Send notification email asynchronously (non-blocking)
      sendStatusEmail(user.email, 'approved')

      toast.success(`${user.name} has been approved`)
      fetchData()
    } catch (err) {
      console.error(err)
      toast.error(`Failed to approve user: ${err.message || JSON.stringify(err)}`)
    }
  }

  async function rejectUser(user) {
    try {
      await supabase
        .from('pending_registrations')
        .update({ status: 'rejected' })
        .eq('id', user.id)

      await supabase.from('admin_activity_logs').insert({
        admin_id: profile?.id,
        action: 'user_rejection',
        details: `Rejected user: ${user.email}`,
      })

      // Send notification email asynchronously (non-blocking)
      sendStatusEmail(user.email, 'rejected')

      toast.success(`${user.name} has been rejected`)
      fetchData()
    } catch (err) {
      toast.error('Failed to reject user')
    }
  }

  async function deleteUser(id) {
    if (!confirm('Are you sure you want to delete this registration?')) return
    try {
      await supabase.from('pending_registrations').delete().eq('id', id)
      toast.success('Registration deleted')
      fetchData()
    } catch (err) {
      toast.error('Failed to delete')
    }
  }

  function deleteApprovedUser(email) {
    if (adminRecord?.role !== 'super_admin') {
      toast.error('Only the Super Administrator can delete user accounts.')
      return
    }
    if (adminEmails.has(email.toLowerCase())) {
      toast.error('Cannot delete an Administrator account.')
      return
    }

    setConfirmAction({
      title: 'Delete User Account',
      description: `Permanently delete ${email}? This removes their login, profile, storage nodes, and file records.`,
      confirmLabel: 'Delete User',
      onConfirm: async () => {
        const { data: { session } } = await supabase.auth.getSession()
        const token = session?.access_token
        const proxyUrl = (import.meta.env.VITE_PROXY_URL || 'https://api.neofilestransfer.site').replace(/\/$/, '')

        const res = await fetch(`${proxyUrl}/admin/users`, {
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email }),
        })

        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(data.error || 'Failed to delete user account')
        }

        setApprovedUsers(prev => prev.filter(u => u.email?.toLowerCase() !== email.toLowerCase()))
        toast.success(`User ${email} permanently deleted`)
        fetchData(false)
      },
    })
  }

  async function togglePauseUser(user) {
    if (adminRecord?.role !== 'super_admin') {
      toast.error('Only the Super Administrator can pause or resume user accounts.')
      return
    }

    const newPausedState = !user.is_paused
    try {
      const { error } = await supabase
        .from('approved_users')
        .update({ is_paused: newPausedState })
        .eq('id', user.id)

      if (error) throw error

      await supabase.from('admin_activity_logs').insert({
        admin_id: profile?.id,
        action: newPausedState ? 'user_pause' : 'user_resume',
        details: `${newPausedState ? 'Paused' : 'Resumed'} user account: ${user.email}`,
      })

      toast.success(`User ${user.email} has been ${newPausedState ? 'paused' : 'resumed'}`)
      fetchData()
    } catch (err) {
      console.error(err)
      toast.error(`Failed to update user status: ${err.message || JSON.stringify(err)}`)
    }
  }

  async function handleAddAdmin(e) {
    e.preventDefault()
    if (!newAdminEmail.trim()) return

    const emailToPromote = newAdminEmail.trim().toLowerCase()

    if (adminRecord?.role !== 'super_admin') {
      toast.error('Only the Super Administrator can add other administrators.')
      return
    }

    setAddingAdmin(true)
    try {
      // 1. Find user in user_profiles
      const { data: userProfile, error: profileErr } = await supabase
        .from('user_profiles')
        .select('id, email')
        .eq('email', emailToPromote)
        .maybeSingle()

      if (profileErr) throw profileErr

      if (!userProfile) {
        toast.error('User must sign up and log in once before being promoted to admin.')
        setAddingAdmin(false)
        return
      }

      // 2. Check directly in DB if already an admin (avoid stale client state)
      const { data: existingAdmin, error: existingAdminErr } = await supabase
        .from('admins')
        .select('id')
        .eq('email', emailToPromote)
        .maybeSingle()

      if (existingAdminErr) throw existingAdminErr
      if (existingAdmin) {
        toast.error('This user is already an administrator.')
        setAddingAdmin(false)
        return
      }

      // 3. Insert into admins table
      const { error: insertErr } = await supabase
        .from('admins')
        .insert({
          user_id: userProfile.id,
          email: userProfile.email,
          role: 'admin',
        })

      if (insertErr) throw insertErr

      // 4. Log admin activity
      await supabase.from('admin_activity_logs').insert({
        admin_id: profile?.id,
        action: 'admin_added',
        details: `Promoted user ${emailToPromote} to admin`,
      })

      toast.success(`${emailToPromote} has been promoted to Admin`)
      setNewAdminEmail('')
      await fetchData(false)
    } catch (err) {
      console.error(err)
      toast.error(`Failed to add admin: ${err.message || JSON.stringify(err)}`)
    } finally {
      setAddingAdmin(false)
    }
  }

  function handleDeleteAdmin(admin) {
    if (adminRecord?.role !== 'super_admin') {
      toast.error('Only the Super Administrator can remove administrators.')
      return
    }

    if (admin.email.toLowerCase() === profile?.email?.toLowerCase()) {
      toast.error('You cannot remove yourself as an administrator.')
      return
    }

    setConfirmAction({
      title: 'Revoke Admin Access',
      description: `Are you sure you want to remove administrator access for ${admin.email}?`,
      confirmLabel: 'Remove Admin',
      onConfirm: async () => {
        const { error: deleteErr } = await supabase
          .from('admins')
          .delete()
          .eq('id', admin.id)

        if (deleteErr) throw deleteErr

        setAdminsList(prev => prev.filter(a => a.id !== admin.id))

        await supabase.from('admin_activity_logs').insert({
          admin_id: profile?.id,
          action: 'admin_removed',
          details: `Removed admin: ${admin.email}`,
        })

        toast.success(`Removed administrator access for ${admin.email}`)
        await fetchData(false)
      },
    })
  }

  async function handleSendBroadcast(e) {
    if (e) e.preventDefault()
    if (!broadcastTitle.trim() || !broadcastBody.trim()) {
      toast.error('Please fill in both Title and Message.')
      return
    }

    if (broadcastTargetType === 'user' && !broadcastUserId) {
      toast.error('Please select a target user.')
      return
    }

    setSendingBroadcast(true)
    try {
      const target = broadcastTargetType === 'topic' ? broadcastTopic : broadcastUserId
      const { data, error } = await supabase.functions.invoke('broadcast-notification', {
        body: {
          title: broadcastTitle.trim(),
          body: broadcastBody.trim(),
          targetType: broadcastTargetType,
          target,
        },
      })

      if (error) {
        let msg = error.message
        try {
          const body = await error.context?.json()
          if (body?.error) msg = body.error
        } catch (_) {}
        throw new Error(msg)
      }
      if (data?.error) throw new Error(data.error)

      toast.success(`Push notification sent successfully! (${data?.sentCount ?? 1} sent)`)
      setBroadcastTitle('')
      setBroadcastBody('')
    } catch (err) {
      console.error('Broadcast error:', err)
      toast.error(`Failed to send broadcast: ${err.message || 'Unknown error'}`)
    } finally {
      setSendingBroadcast(false)
    }
  }

  async function toggleSetting(key) {
    let currentVal
    if (key === 'maintenance_mode') {
      currentVal = !!systemSettings[key]
    } else {
      currentVal = systemSettings[key] !== false
    }
    const newVal = !currentVal

    // Update local state immediately for instant feedback
    setSystemSettings(prev => ({ ...prev, [key]: newVal }))

    try {
      await supabase
        .from('system_settings')
        .upsert({ key, value: newVal }, { onConflict: 'key' })
      
      const action = newVal ? `${key}_enabled` : `${key}_disabled`
      await supabase.from('admin_activity_logs').insert({
        admin_id: profile?.id,
        action,
        details: `Toggled ${key}: ${newVal}`,
      })

      // Auto broadcast FCM notification for maintenance mode
      if (key === 'maintenance_mode') {
        try {
          await supabase.functions.invoke('broadcast-notification', {
            body: {
              title: newVal ? '⚠️ Neo Files Maintenance Mode' : '✅ Neo Files is Back Online',
              body: newVal
                ? 'App is currently undergoing scheduled maintenance. Services will resume shortly.'
                : 'Maintenance is complete! You can now upload and share files normally.',
              targetType: 'topic',
              target: 'all_users',
            },
          })
        } catch (fcmErr) {
          console.error('Maintenance FCM broadcast error:', fcmErr)
        }
      }

      toast.success(`${key.replaceAll('_', ' ')} ${newVal ? 'enabled' : 'disabled'}`)
    } catch (err) {
      // Revert state on error
      setSystemSettings(prev => ({ ...prev, [key]: currentVal }))
      toast.error('Failed to update setting')
    }
  }

  function handleSignOut() {
    setShowLogoutConfirm(true)
  }

  async function confirmSignOut() {
    await supabase.from('admin_activity_logs').insert({
      admin_id: profile?.id,
      action: 'admin_logout',
      details: 'Admin logged out',
    })
    await signOut()
    navigate('/', { replace: true })
  }

  const getUserBucketInfo = (email) => {
    const uid = userEmailToId.get((email || '').toLowerCase())
    if (!uid) return { hasBucket: false, label: 'No Bucket' }
    const userNodes = storageNodes.filter(n => n.owner_user_id === uid)
    if (userNodes.length === 0) return { hasBucket: false, label: 'No Bucket' }
    const hasR2 = userNodes.some(n => /\.r2\.cloudflarestorage\.com/i.test(n.endpoint || ''))
    const hasB2 = userNodes.some(n => !/\.r2\.cloudflarestorage\.com/i.test(n.endpoint || ''))
    if (hasR2 && hasB2) return { hasBucket: true, label: 'B2 + R2' }
    return { hasBucket: true, label: hasR2 ? 'R2' : 'B2' }
  }

  const userIdToEmail = new Map()
  userEmailToId.forEach((uid, em) => userIdToEmail.set(uid, em))

  function handleDisableShareLink(link) {
    setConfirmAction({
      title: 'Disable Share Link',
      description: `Make "${link.file_name}" private and disable its public share link immediately?`,
      confirmLabel: 'Disable Link',
      onConfirm: async () => {
        const { data: { session } } = await supabase.auth.getSession()
        const token = session?.access_token
        const proxyUrl = (import.meta.env.VITE_PROXY_URL || 'https://api.neofilestransfer.site').replace(/\/$/, '')
        const res = await fetch(`${proxyUrl}/admin/files/disable-share`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ file_id: link.id, file_name: link.file_name }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || 'Failed to disable share link')
        setPublicLinks(prev => prev.filter(l => l.id !== link.id))
        toast.success(`Share link disabled for ${link.file_name}`)
      },
    })
  }

  async function handleSaveBlockedExtensions(e) {
    e.preventDefault()
    setSavingBlockedExt(true)
    try {
      const list = blockedExtInput
        .split(/[,\s]+/)
        .map(s => s.replace(/^\./, '').trim().toLowerCase())
        .filter(Boolean)
      const uniqueList = Array.from(new Set(list))
      const { error } = await supabase
        .from('system_settings')
        .upsert({ key: 'blocked_extensions', value: uniqueList }, { onConflict: 'key' })
      if (error) throw error
      setSystemSettings(prev => ({ ...prev, blocked_extensions: uniqueList }))
      setBlockedExtInput(uniqueList.join(', '))
      toast.success(`Saved ${uniqueList.length} blocked extensions`)
    } catch (err) {
      toast.error(err.message || 'Failed to save blocked extensions')
    } finally {
      setSavingBlockedExt(false)
    }
  }

  function exportUsersCsv() {
    const rows = [['Email', 'Status', 'Storage', 'Joined At']]
    filteredApproved.forEach(u => {
      const b = getUserBucketInfo(u.email)
      rows.push([
        u.email || '',
        u.is_paused ? 'Paused' : 'Active',
        b.label,
        u.approved_at || '',
      ])
    })
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `neo-files-users-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    toast.success(`Exported ${filteredApproved.length} users to CSV`)
  }

  const adminEmails = new Set(adminsList.map(a => a.email.toLowerCase()))

  const filteredPending = pendingUsers.filter(u =>
    u.status === 'pending' &&
    !adminEmails.has(u.email?.toLowerCase()) && (
      u.name?.toLowerCase().includes(search.toLowerCase()) ||
      u.email?.toLowerCase().includes(search.toLowerCase())
    )
  )

  const filteredApproved = approvedUsers.filter(u => {
    if (adminEmails.has(u.email?.toLowerCase())) return false
    if (!u.email?.toLowerCase().includes(search.toLowerCase())) return false
    if (userFilter === 'active') return !u.is_paused
    if (userFilter === 'paused') return Boolean(u.is_paused)
    if (userFilter === 'no_bucket') return !getUserBucketInfo(u.email).hasBucket
    return true
  })

  const filteredPublicLinks = publicLinks.filter(l => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    const ownerEmail = userIdToEmail.get(l.user_id) || ''
    return (l.file_name || '').toLowerCase().includes(q) || ownerEmail.toLowerCase().includes(q)
  })

  const pendingCount = pendingUsers.filter(u => u.status === 'pending' && !adminEmails.has(u.email?.toLowerCase())).length
  const approvedCount = approvedUsers.filter(u => !adminEmails.has(u.email?.toLowerCase())).length
  const activeUserCount = approvedUsers.filter(u => !adminEmails.has(u.email?.toLowerCase()) && !u.is_paused).length
  const pausedUserCount = approvedUsers.filter(u => !adminEmails.has(u.email?.toLowerCase()) && u.is_paused).length
  const noBucketUserCount = approvedUsers.filter(u => !adminEmails.has(u.email?.toLowerCase()) && !getUserBucketInfo(u.email).hasBucket).length

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Sticky Glass Header */}
      <header className="sticky top-0 z-30 bg-card/90 backdrop-blur-xl border-b border-border h-16 flex items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 bg-primary rounded-xl flex items-center justify-center shadow-sm shrink-0">
            <ShieldCheck size={18} className="text-primary-foreground" />
          </div>
          <div className="min-w-0">
            <span className="font-bold text-foreground font-['Space_Grotesk'] block truncate">Admin Console</span>
            <span className="text-[11px] text-muted-foreground hidden sm:block">Neo Files Management</span>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {profile?.avatar_url && (
            <img
              src={profile.avatar_url}
              alt="Avatar"
              className="w-8 h-8 rounded-full border border-border object-cover"
            />
          )}
          <ThemeToggle />
          <span className="text-xs text-muted-foreground hidden md:block max-w-[200px] truncate">{profile?.email}</span>
          <button
            onClick={handleSignOut}
            className="p-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
            title="Sign Out"
            aria-label="Sign Out"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 space-y-6">
        {/* Responsive Stats Grid (2x2 on mobile, 4 cols on desktop) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatCard icon={Users} label="Total Users" value={approvedCount} color="blue" />
          <StatCard icon={UserCheck} label="Active Users" value={activeUserCount} color="green" />
          <StatCard icon={Pause} label="Paused Users" value={pausedUserCount} color="orange" />
          <StatCard icon={ShieldCheck} label="Administrators" value={adminsList.length} color="primary" />
        </div>

        {/* Scrollable Tabs Bar + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto bg-card rounded-xl border border-border p-1 shadow-sm">
            <button
              onClick={() => navigateTab('approved')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all flex items-center gap-1.5 ${
                activeTab === 'approved' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Users size={15} />
              Users ({approvedCount})
            </button>
            <button
              onClick={() => navigateTab('admins')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all flex items-center gap-1.5 ${
                activeTab === 'admins' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <ShieldCheck size={15} />
              Admins ({adminsList.length})
            </button>
            <button
              onClick={() => navigateTab('links')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all flex items-center gap-1.5 ${
                activeTab === 'links' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Link2 size={15} />
              Share Links ({publicLinks.length})
            </button>
            <button
              onClick={() => navigateTab('broadcast')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all flex items-center gap-1.5 ${
                activeTab === 'broadcast' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Radio size={15} />
              Broadcast
            </button>
            <button
              onClick={() => navigateTab('settings')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all flex items-center gap-1.5 ${
                activeTab === 'settings' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Settings size={15} />
              Settings
            </button>
            {pendingCount > 0 && (
              <button
                onClick={() => navigateTab('pending')}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all flex items-center gap-1.5 ${
                  activeTab === 'pending' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <Clock size={15} />
                Legacy ({pendingCount})
              </button>
            )}
          </div>

          {activeTab !== 'settings' && activeTab !== 'admins' && activeTab !== 'broadcast' && (
            <div className="relative w-full md:w-72">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search by email..."
                className="input-field pl-9 w-full"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
          )}
        </div>

        {/* Content */}
        {loading ? (
          <div className="rounded-2xl border border-border bg-card p-4 divide-y divide-border/60">
            {[1, 2, 3, 4, 5, 6].map(i => (
              <div key={i} className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-full skeleton-shimmer flex-shrink-0" />
                  <div className="flex-1 space-y-1.5 max-w-xs">
                    <div className="h-3.5 w-40 rounded skeleton-shimmer" />
                    <div className="h-2.5 w-52 rounded skeleton-shimmer" />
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
        ) : (
          <>
            {/* Pending Tab (legacy) */}
            {activeTab === 'pending' && (
              <div className="bg-card rounded-2xl border border-border overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="bg-muted/60 border-b border-border">
                        <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Name</th>
                        <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Email</th>
                        <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3 hidden md:table-cell">Phone</th>
                        <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Status</th>
                        <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3 hidden sm:table-cell">Submitted</th>
                        <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredPending.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="text-center py-8 text-muted-foreground text-sm">
                            No pending registrations
                          </td>
                        </tr>
                      ) : (
                        filteredPending.map(user => (
                          <tr key={user.id} className="hover:bg-muted/40 transition-colors">
                            <td className="px-4 py-3 text-sm font-medium text-foreground">{user.name}</td>
                            <td className="px-4 py-3 text-sm text-muted-foreground truncate max-w-[150px] sm:max-w-xs">{user.email}</td>
                            <td className="px-4 py-3 text-sm text-muted-foreground hidden md:table-cell">{user.phone}</td>
                            <td className="px-4 py-3">
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-500">
                                {user.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-sm text-muted-foreground hidden sm:table-cell">{formatDate(user.submitted_at)}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1">
                                <button onClick={() => approveUser(user)} className="p-1.5 text-emerald-500 hover:bg-muted rounded-lg" title="Approve"><Check size={16} /></button>
                                <button onClick={() => rejectUser(user)} className="p-1.5 text-destructive hover:bg-muted rounded-lg" title="Reject"><X size={16} /></button>
                                <button onClick={() => deleteUser(user.id)} className="p-1.5 text-muted-foreground hover:bg-muted rounded-lg" title="Delete"><Trash2 size={16} /></button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Users Tab (Quick Filters + CSV Export + Responsive Mobile Cards + Desktop Table) */}
            {activeTab === 'approved' && (
              <div className="space-y-4">
                {/* Quick Filter Pills + CSV Export */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: 'all', label: `All (${approvedCount})` },
                      { id: 'active', label: `Active (${activeUserCount})` },
                      { id: 'paused', label: `Paused (${pausedUserCount})` },
                      { id: 'no_bucket', label: `No Bucket (${noBucketUserCount})` },
                    ].map(pill => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setUserFilter(pill.id)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                          userFilter === pill.id
                            ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                            : 'bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={exportUsersCsv}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-card hover:bg-muted text-foreground border border-border inline-flex items-center gap-1.5 shadow-sm transition-colors"
                  >
                    <Download size={14} /> Export CSV
                  </button>
                </div>

                {/* Mobile Card View (< md) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:hidden">
                  {filteredApproved.length === 0 ? (
                    <div className="col-span-full bg-card border border-border rounded-2xl p-8 text-center text-muted-foreground text-sm">
                      No users found
                    </div>
                  ) : (
                    filteredApproved.map(user => {
                      const bucket = getUserBucketInfo(user.email)
                      return (
                      <div key={user.id} className="bg-card border border-border rounded-2xl p-4 space-y-3 shadow-sm">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground truncate">{user.email}</p>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-xs text-muted-foreground">Joined {formatDate(user.approved_at)}</span>
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                bucket.hasBucket
                                  ? 'bg-primary/10 text-primary border-primary/20'
                                  : 'bg-muted text-muted-foreground border-border'
                              }`}>
                                {bucket.label}
                              </span>
                            </div>
                          </div>
                          <span className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                            user.is_paused
                              ? 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                              : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${user.is_paused ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'}`} />
                            {user.is_paused ? 'Paused' : 'Active'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 pt-2 border-t border-border">
                          {adminRecord?.role === 'super_admin' && (
                            <button
                              onClick={() => togglePauseUser(user)}
                              className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                                user.is_paused
                                  ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20 hover:bg-emerald-500/20'
                                  : 'bg-amber-500/10 text-amber-500 border-amber-500/20 hover:bg-amber-500/20'
                              }`}
                            >
                              {user.is_paused ? <><Play size={14} /> Resume</> : <><Pause size={14} /> Pause</>}
                            </button>
                          )}
                          <a
                            href={`mailto:${user.email}`}
                            className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-muted hover:bg-accent text-foreground border border-border transition-colors"
                          >
                            <Mail size={14} /> Email
                          </a>
                          {adminRecord?.role === 'super_admin' && (
                            <button
                              onClick={() => deleteApprovedUser(user.email)}
                              className="py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-destructive/10 hover:bg-destructive/20 text-destructive border border-destructive/20 transition-colors"
                              title="Delete User Account"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                      )
                    })
                  )}
                </div>

                {/* Desktop Table View (>= md) */}
                <div className="hidden md:block bg-card rounded-2xl border border-border overflow-hidden shadow-sm">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-muted/60 border-b border-border">
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Email</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Storage</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Status</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Joined</th>
                          <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {filteredApproved.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="text-center py-10 text-muted-foreground text-sm">
                              No users found
                            </td>
                          </tr>
                        ) : (
                          filteredApproved.map(user => {
                            const bucket = getUserBucketInfo(user.email)
                            return (
                            <tr key={user.id} className="hover:bg-muted/40 transition-colors">
                              <td className="px-5 py-3.5 text-sm font-medium text-foreground">{user.email}</td>
                              <td className="px-5 py-3.5">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border ${
                                  bucket.hasBucket
                                    ? 'bg-primary/10 text-primary border-primary/20'
                                    : 'bg-muted text-muted-foreground border-border'
                                }`}>
                                  {bucket.label}
                                </span>
                              </td>
                              <td className="px-5 py-3.5">
                                <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                                  user.is_paused
                                    ? 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                                    : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                                }`}>
                                  <span className={`w-1.5 h-1.5 rounded-full ${
                                    user.is_paused ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'
                                  }`} />
                                  {user.is_paused ? 'Paused' : 'Active'}
                                </span>
                              </td>
                              <td className="px-5 py-3.5 text-sm text-muted-foreground">{formatDate(user.approved_at)}</td>
                              <td className="px-5 py-3.5">
                                <div className="flex items-center justify-end gap-1.5">
                                  {adminRecord?.role === 'super_admin' && (
                                    <button
                                      onClick={() => togglePauseUser(user)}
                                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                                        user.is_paused
                                          ? 'text-emerald-500 border-emerald-500/20 hover:bg-emerald-500/10'
                                          : 'text-amber-500 border-amber-500/20 hover:bg-amber-500/10'
                                      }`}
                                      title={user.is_paused ? "Resume Account" : "Pause Account"}
                                    >
                                      {user.is_paused ? <><Play size={14} /> Resume</> : <><Pause size={14} /> Pause</>}
                                    </button>
                                  )}
                                  <a
                                    href={`mailto:${user.email}`}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 text-foreground bg-muted hover:bg-accent border border-border transition-colors"
                                    title="Email"
                                  >
                                    <Mail size={14} /> Email
                                  </a>
                                  {adminRecord?.role === 'super_admin' && (
                                    <button
                                      onClick={() => deleteApprovedUser(user.email)}
                                      className="p-1.5 rounded-lg text-destructive hover:bg-destructive/10 border border-destructive/20 transition-colors"
                                      title="Delete User Account"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Share Links Moderation Tab */}
            {activeTab === 'links' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:hidden">
                  {filteredPublicLinks.length === 0 ? (
                    <div className="col-span-full bg-card border border-border rounded-2xl p-8 text-center text-muted-foreground text-sm">
                      No public share links found
                    </div>
                  ) : (
                    filteredPublicLinks.map(link => (
                      <div key={link.id} className="bg-card border border-border rounded-2xl p-4 space-y-3 shadow-sm">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">{link.file_name}</p>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">{userIdToEmail.get(link.user_id) || 'Unknown owner'}</p>
                        </div>
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>{link.is_folder ? 'Folder' : formatFileSize(link.file_size || 0)}</span>
                          <span className="font-semibold text-foreground">{link.download_count || 0} downloads</span>
                        </div>
                        <div className="flex items-center gap-2 pt-2 border-t border-border">
                          <a
                            href={generateShareUrl(link.unique_share_hash)}
                            target="_blank"
                            rel="noreferrer"
                            className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-muted hover:bg-accent text-foreground border border-border"
                          >
                            <ExternalLink size={14} /> Open
                          </a>
                          <button
                            onClick={() => handleDisableShareLink(link)}
                            className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-destructive/10 hover:bg-destructive/20 text-destructive border border-destructive/20"
                          >
                            <ShieldOff size={14} /> Disable
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="hidden md:block bg-card rounded-2xl border border-border overflow-hidden shadow-sm">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-muted/60 border-b border-border">
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">File</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Owner</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Size</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Downloads</th>
                          <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {filteredPublicLinks.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="text-center py-10 text-muted-foreground text-sm">
                              No public share links found
                            </td>
                          </tr>
                        ) : (
                          filteredPublicLinks.map(link => (
                            <tr key={link.id} className="hover:bg-muted/40 transition-colors">
                              <td className="px-5 py-3.5 text-sm font-medium text-foreground max-w-[220px] truncate">{link.file_name}</td>
                              <td className="px-5 py-3.5 text-sm text-muted-foreground max-w-[200px] truncate">{userIdToEmail.get(link.user_id) || 'Unknown'}</td>
                              <td className="px-5 py-3.5 text-sm text-muted-foreground">{link.is_folder ? 'Folder' : formatFileSize(link.file_size || 0)}</td>
                              <td className="px-5 py-3.5 text-sm font-semibold text-foreground">{link.download_count || 0}</td>
                              <td className="px-5 py-3.5">
                                <div className="flex items-center justify-end gap-1.5">
                                  <a
                                    href={generateShareUrl(link.unique_share_hash)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 bg-muted hover:bg-accent text-foreground border border-border"
                                  >
                                    <ExternalLink size={14} /> Open
                                  </a>
                                  <button
                                    onClick={() => handleDisableShareLink(link)}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 bg-destructive/10 hover:bg-destructive/20 text-destructive border border-destructive/20"
                                  >
                                    <ShieldOff size={14} /> Disable
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Admins Tab */}
            {activeTab === 'admins' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Add Admin Form (visible only to super_admin) */}
                {adminRecord?.role === 'super_admin' ? (
                  <div className="card h-fit">
                    <h3 className="font-semibold text-foreground flex items-center gap-2 mb-4">
                      <ShieldCheck size={18} className="text-primary" /> Promote User to Admin
                    </h3>
                    <form onSubmit={handleAddAdmin} className="space-y-4">
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                          User Email Address
                        </label>
                        <input
                          type="email"
                          placeholder="user@example.com"
                          className="input-field w-full"
                          value={newAdminEmail}
                          onChange={e => setNewAdminEmail(e.target.value)}
                          required
                          disabled={addingAdmin}
                        />
                        <p className="text-xs text-muted-foreground mt-1.5">
                          The user must have signed in at least once before they can be promoted.
                        </p>
                      </div>
                      <button
                        type="submit"
                        className="btn-primary flex items-center justify-center gap-2 w-full"
                        disabled={addingAdmin}
                      >
                        {addingAdmin ? (
                          <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : 'Promote to Admin'}
                      </button>
                    </form>
                  </div>
                ) : (
                  <div className="card h-fit border-amber-500/20 bg-amber-500/5">
                    <p className="text-sm text-amber-500 flex items-center gap-2">
                      <ShieldCheck size={16} /> Only the Super Administrator can add or remove other administrators.
                    </p>
                  </div>
                )}

                {/* Admins List */}
                <div className="lg:col-span-2 bg-card rounded-2xl border border-border overflow-hidden shadow-sm">
                  <div className="px-5 py-3.5 bg-muted/60 border-b border-border flex items-center justify-between">
                    <h3 className="font-semibold text-foreground">Administrators List</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-muted/40 border-b border-border">
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Email</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Role</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3 hidden sm:table-cell">Added At</th>
                          {adminRecord?.role === 'super_admin' && (
                            <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Actions</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {adminsList.map(admin => (
                          <tr key={admin.id} className="hover:bg-muted/40 transition-colors">
                            <td className="px-4 py-3 text-sm font-medium text-foreground flex items-center gap-2 truncate max-w-[180px] sm:max-w-xs">
                              {admin.avatar_url ? (
                                <img
                                  src={admin.avatar_url}
                                  alt="Avatar"
                                  className="w-6 h-6 rounded-full border border-border object-cover flex-shrink-0"
                                />
                              ) : (
                                <div className="w-6 h-6 bg-primary/15 border border-primary/20 text-primary rounded-full flex items-center justify-center text-[10px] font-bold flex-shrink-0">
                                  A
                                </div>
                              )}
                              <span className="truncate">{admin.email}</span>
                            </td>
                            <td className="px-4 py-3 text-sm">
                              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                                admin.role === 'super_admin' ? 'bg-purple-500/10 text-purple-500' : 'bg-primary/10 text-primary'
                              }`}>
                                {admin.role === 'super_admin' ? 'Super Admin' : 'Admin'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-sm text-muted-foreground hidden sm:table-cell">{formatDate(admin.created_at)}</td>
                            {adminRecord?.role === 'super_admin' && (
                              <td className="px-4 py-3 text-sm text-right">
                                {admin.email.toLowerCase() !== profile?.email?.toLowerCase() && admin.role !== 'super_admin' ? (
                                  <button
                                    onClick={() => handleDeleteAdmin(admin)}
                                    className="p-1.5 text-destructive hover:bg-destructive/10 rounded-lg transition-colors"
                                    title="Revoke Admin Access"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                ) : (
                                  <span className="text-xs text-muted-foreground italic">Protected</span>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Settings Tab */}
            {activeTab === 'settings' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="card space-y-4 h-fit">
                  <h3 className="font-semibold text-foreground flex items-center gap-2">
                    <Activity size={18} className="text-primary" /> System Controls
                  </h3>
                  <SettingToggle
                    label="Maintenance Mode"
                    description="When enabled, the platform shows a maintenance page to all users."
                    checked={systemSettings.maintenance_mode || false}
                    onChange={() => toggleSetting('maintenance_mode')}
                  />
                  <SettingToggle
                    label="Downloads Enabled"
                    description="Allow users to download files through share links."
                    checked={systemSettings.downloads_enabled !== false}
                    onChange={() => toggleSetting('downloads_enabled')}
                  />
                  <SettingToggle
                    label="Sharing Enabled"
                    description="Allow users to generate new share links."
                    checked={systemSettings.sharing_enabled !== false}
                    onChange={() => toggleSetting('sharing_enabled')}
                  />
                </div>

                <form onSubmit={handleSaveBlockedExtensions} className="card space-y-4 h-fit">
                  <div>
                    <h3 className="font-semibold text-foreground flex items-center gap-2">
                      <ShieldOff size={18} className="text-destructive" /> Blocked File Extensions
                    </h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      Comma-separated list of file extensions that users cannot upload.
                    </p>
                  </div>
                  <textarea
                    rows={3}
                    className="input-field w-full font-mono text-xs"
                    value={blockedExtInput}
                    onChange={e => setBlockedExtInput(e.target.value)}
                    placeholder="exe, bat, cmd, sh, ps1"
                  />
                  <button
                    type="submit"
                    disabled={savingBlockedExt}
                    className="btn-primary w-full"
                  >
                    {savingBlockedExt ? 'Saving...' : 'Save Blocked Extensions'}
                  </button>
                </form>
              </div>
            )}

            {/* Broadcast & Push Notifications Tab */}
            {activeTab === 'broadcast' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Compose Form */}
                <div className="lg:col-span-2 card space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-4">
                    <div>
                      <h3 className="font-semibold text-lg text-foreground flex items-center gap-2">
                        <Radio size={20} className="text-primary" /> Push Broadcast Console
                      </h3>
                      <p className="text-xs text-muted-foreground mt-1">
                        Send real-time push notifications to Android devices even when the app is completely closed.
                      </p>
                    </div>
                    <span className="w-fit px-2.5 py-1 bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 rounded-full text-xs font-semibold flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" /> FCM Live
                    </span>
                  </div>

                  <form onSubmit={handleSendBroadcast} className="space-y-4">
                    {/* Target Selector */}
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                        Broadcast Target
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => { setBroadcastTargetType('topic'); setBroadcastTopic('all_users'); }}
                          className={`p-3 rounded-xl border text-left transition-all ${
                            broadcastTargetType === 'topic' && broadcastTopic === 'all_users'
                              ? 'bg-primary/10 border-primary text-primary'
                              : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                          }`}
                        >
                          <div className="font-semibold text-sm flex items-center gap-2">
                            <Users size={16} /> All Active Users
                          </div>
                          <div className="text-xs opacity-80 mt-1">/topics/all_users</div>
                        </button>

                        <button
                          type="button"
                          onClick={() => { setBroadcastTargetType('topic'); setBroadcastTopic('app_updates'); }}
                          className={`p-3 rounded-xl border text-left transition-all ${
                            broadcastTargetType === 'topic' && broadcastTopic === 'app_updates'
                              ? 'bg-primary/10 border-primary text-primary'
                              : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                          }`}
                        >
                          <div className="font-semibold text-sm flex items-center gap-2">
                            <Smartphone size={16} /> App Updates
                          </div>
                          <div className="text-xs opacity-80 mt-1">/topics/app_updates</div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setBroadcastTargetType('user')}
                          className={`p-3 rounded-xl border text-left transition-all ${
                            broadcastTargetType === 'user'
                              ? 'bg-primary/10 border-primary text-primary'
                              : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                          }`}
                        >
                          <div className="font-semibold text-sm flex items-center gap-2">
                            <UserCheck size={16} /> Specific User
                          </div>
                          <div className="text-xs opacity-80 mt-1">Target individual device</div>
                        </button>
                      </div>
                    </div>

                    {/* Specific User Dropdown */}
                    {broadcastTargetType === 'user' && (
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">
                          Select User
                        </label>
                        <select
                          className="input-field w-full"
                          value={broadcastUserId}
                          onChange={(e) => setBroadcastUserId(e.target.value)}
                        >
                          <option value="">-- Choose User --</option>
                          {approvedUsers.map((u) => (
                            <option key={u.id} value={u.user_id || u.id}>
                              {u.email} ({u.name || 'User'})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Notification Title */}
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">
                        Notification Title
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. ⚠️ Scheduled Maintenance Notice"
                        className="input-field w-full"
                        value={broadcastTitle}
                        onChange={(e) => setBroadcastTitle(e.target.value)}
                        maxLength={100}
                      />
                    </div>

                    {/* Notification Message */}
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">
                        Notification Message Body
                      </label>
                      <textarea
                        rows={4}
                        placeholder="Enter the notification description that users will see in their phone status bar..."
                        className="input-field w-full resize-none"
                        value={broadcastBody}
                        onChange={(e) => setBroadcastBody(e.target.value)}
                        maxLength={300}
                      />
                    </div>

                    {/* Submit Button */}
                    <button
                      type="submit"
                      disabled={sendingBroadcast}
                      className="w-full py-3 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-primary/25 disabled:opacity-50"
                    >
                      {sendingBroadcast ? (
                        <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <>
                          <Send size={16} /> Send Push Broadcast
                        </>
                      )}
                    </button>
                  </form>
                </div>

                {/* Quick Presets & Tips */}
                <div className="space-y-4">
                  <div className="card space-y-3">
                    <h4 className="font-semibold text-foreground flex items-center gap-2 text-sm">
                      <Sparkles size={16} className="text-amber-500" /> Quick Notification Templates
                    </h4>
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBroadcastTitle('⚠️ Scheduled System Maintenance')
                          setBroadcastBody('Neo Files will undergo routine server updates today. Please complete critical uploads.')
                          setBroadcastTargetType('topic')
                          setBroadcastTopic('all_users')
                        }}
                        className="w-full text-left p-3 rounded-xl bg-muted/50 hover:bg-muted border border-border transition-colors"
                      >
                        <div className="text-xs font-semibold text-amber-500 flex items-center gap-1.5">
                          <AlertTriangle size={13} /> Maintenance Notice
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          Scheduled system maintenance announcement template
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setBroadcastTitle('🚀 New App Update Available!')
                          setBroadcastBody('A new update with improved upload speed and background transfer is now available. Tap to update!')
                          setBroadcastTargetType('topic')
                          setBroadcastTopic('app_updates')
                        }}
                        className="w-full text-left p-3 rounded-xl bg-muted/50 hover:bg-muted border border-border transition-colors"
                      >
                        <div className="text-xs font-semibold text-primary flex items-center gap-1.5">
                          <Smartphone size={13} /> App Update Notice
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          Notify users of a newly released version build
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setBroadcastTitle('✅ System Online & Operational')
                          setBroadcastBody('All Neo Files services are running smoothly at peak performance. Enjoy fast file sharing!')
                          setBroadcastTargetType('topic')
                          setBroadcastTopic('all_users')
                        }}
                        className="w-full text-left p-3 rounded-xl bg-muted/50 hover:bg-muted border border-border transition-colors"
                      >
                        <div className="text-xs font-semibold text-emerald-500 flex items-center gap-1.5">
                          <Check size={13} /> All Systems Normal
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          Post-maintenance recovery announcement
                        </div>
                      </button>
                    </div>
                  </div>

                  <div className="card space-y-2 bg-muted/40">
                    <h4 className="font-semibold text-foreground flex items-center gap-2 text-xs uppercase tracking-wider">
                      <Bell size={14} className="text-primary" /> How Closed-App Push Works
                    </h4>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Android devices maintain an OS-level connection to Google Play Services. Even if the user swipes away Neo Files or the phone screen is locked, these push broadcasts will instantly pop up in the status bar tray.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* In-Website Confirmation Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="w-full max-w-md bg-card border border-border rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-destructive/10 border border-destructive/20 flex items-center justify-center shrink-0 text-destructive">
                <AlertTriangle size={20} />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-foreground font-['Space_Grotesk']">
                  {confirmAction.title}
                </h3>
                <p className="text-xs sm:text-sm text-muted-foreground mt-1 leading-relaxed">
                  {confirmAction.description}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-accent text-foreground border border-border transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true)
                  try {
                    await confirmAction.onConfirm()
                    setConfirmAction(null)
                  } catch (err) {
                    toast.error(err.message || 'Action failed')
                  } finally {
                    setConfirmBusy(false)
                  }
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-destructive hover:bg-destructive/90 text-destructive-foreground shadow-sm transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {confirmBusy ? 'Processing...' : confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sign Out Confirmation Modal */}
      <LogoutConfirmModal
        isOpen={showLogoutConfirm}
        onClose={() => setShowLogoutConfirm(false)}
        onConfirm={confirmSignOut}
      />
    </div>
  )
}

function StatCard({ icon: Icon, label, value, color }) {
  const colors = {
    blue: 'bg-blue-500/15 text-blue-500',
    orange: 'bg-amber-500/15 text-amber-500',
    green: 'bg-emerald-500/15 text-emerald-500',
    primary: 'bg-primary/15 text-primary',
  }
  return (
    <div className="card flex items-center gap-3 sm:gap-4 p-4">
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${colors[color]}`}>
        <Icon size={20} />
      </div>
      <div className="min-w-0">
        <p className="text-xl sm:text-2xl font-bold text-foreground leading-none">{value}</p>
        <p className="text-xs text-muted-foreground mt-1 truncate">{label}</p>
      </div>
    </div>
  )
}

function SettingToggle({ label, description, checked, onChange }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 border-b border-border last:border-0">
      <div>
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
      </div>
      <button
        onClick={onChange}
        className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${
          checked ? 'bg-primary' : 'bg-muted-foreground/30'
        }`}
      >
        <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`} />
      </button>
    </div>
  )
}
