import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../services/supabase'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { 
  User, Shield, LogOut, Check, Bell, Send, Monitor, Smartphone,
  RefreshCw, CheckCircle2, HardDrive, Plus, Trash2, Eye, EyeOff, ArrowRightLeft, HelpCircle
} from 'lucide-react'
import { formatErrorMessage, formatFileSize } from '../utils/helpers'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import LogoutConfirmModal from '../components/LogoutConfirmModal'

export default function SettingsPage() {
  const { profile, signOut, refreshProfile, currentSessionKey } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [activeTab, setActiveTab] = useState(() => {
    const t = searchParams.get('tab')
    return t === 'b2' || t === 'security' ? t : 'profile'
  })

  useEffect(() => {
    const t = searchParams.get('tab')
    if (t === 'b2' || t === 'security' || t === 'profile') {
      setActiveTab(t)
    }
  }, [searchParams])
  const [displayName, setDisplayName] = useState(profile?.name || '')
  const [saving, setSaving] = useState(false)
  const [notifyOnDownload, setNotifyOnDownload] = useState(Boolean(profile?.notify_on_download))
  const [webhookUrl, setWebhookUrl] = useState(profile?.download_webhook_url || '')
  const [telegramBotToken, setTelegramBotToken] = useState(profile?.telegram_bot_token || '')
  const [telegramChatId, setTelegramChatId] = useState(profile?.telegram_chat_id || '')
  const [savingWebhook, setSavingWebhook] = useState(false)
  const [testingWebhook, setTestingWebhook] = useState(false)
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
  const [activeDevices, setActiveDevices] = useState([])
  const [loadingDevices, setLoadingDevices] = useState(false)
  const [showWebhookHelp, setShowWebhookHelp] = useState(false)
  const [webhookHelpTab, setWebhookHelpTab] = useState('discord')

  useEffect(() => {
    if (!profile?.id || activeTab !== 'security') return
    loadActiveDevices()

    const channel = supabase
      .channel(`settings-sessions-${profile.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_sessions', filter: `user_id=eq.${profile.id}` },
        () => loadActiveDevices(true)
      )
      .subscribe()

    return () => supabase.removeChannel(channel)
  }, [profile?.id, activeTab])

  async function loadActiveDevices(silent = false) {
    if (!silent) setLoadingDevices(true)
    try {
      const { data, error } = await supabase
        .from('user_sessions')
        .select('*')
        .eq('user_id', profile.id)
        .order('last_active_at', { ascending: false })
      if (error) throw error
      setActiveDevices(data || [])
    } catch (_) {
      setActiveDevices([])
    } finally {
      if (!silent) setLoadingDevices(false)
    }
  }

  async function revokeDeviceSession(sessionRow) {
    if (sessionRow.session_key === currentSessionKey) {
      await confirmLogout()
      return
    }
    try {
      const { error } = await supabase
        .from('user_sessions')
        .delete()
        .eq('id', sessionRow.id)
      if (error) throw error
      setActiveDevices(prev => prev.filter(s => s.id !== sessionRow.id))
      toast.success(`Logged out ${sessionRow.device_name}`)
    } catch (err) {
      toast.error(err.message || 'Failed to log out device')
    }
  }

  async function revokeAllOtherDevices() {
    try {
      const { error } = await supabase
        .from('user_sessions')
        .delete()
        .eq('user_id', profile.id)
        .neq('session_key', currentSessionKey)
      if (error) throw error
      setActiveDevices(prev => prev.filter(s => s.session_key === currentSessionKey))
      toast.success('Logged out all other devices')
    } catch (err) {
      toast.error(err.message || 'Failed to log out other devices')
    }
  }

  useEffect(() => {
    setNotifyOnDownload(Boolean(profile?.notify_on_download))
    setWebhookUrl(profile?.download_webhook_url || '')
    setTelegramBotToken(profile?.telegram_bot_token || '')
    setTelegramChatId(profile?.telegram_chat_id || '')
  }, [profile?.id])

  async function saveWebhookSettings() {
    setSavingWebhook(true)
    try {
      const { error } = await supabase
        .from('user_profiles')
        .update({
          notify_on_download: notifyOnDownload,
          download_webhook_url: webhookUrl.trim() || null,
          telegram_bot_token: telegramBotToken.trim() || null,
          telegram_chat_id: telegramChatId.trim() || null,
        })
        .eq('id', profile.id)
      if (error) throw error
      toast.success('Notification settings saved!')
      if (refreshProfile) await refreshProfile()
    } catch (err) {
      toast.error(err.message || 'Failed to save notification settings (run migration 036 if missing)')
    } finally {
      setSavingWebhook(false)
    }
  }

  async function testWebhookNotification() {
    setTestingWebhook(true)
    try {
      let sent = false
      const msg = 'NeoFiles Test Alert: Download webhook notifications are connected!'
      if (webhookUrl.trim()) {
        const res = await fetch(webhookUrl.trim(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: msg }),
        })
        if (!res.ok) throw new Error(`Discord/Webhook returned ${res.status}`)
        sent = true
      }
      if (telegramBotToken.trim() && telegramChatId.trim()) {
        const res = await fetch(`https://api.telegram.org/bot${telegramBotToken.trim()}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: telegramChatId.trim(), text: msg }),
        })
        if (!res.ok) throw new Error(`Telegram API returned ${res.status}`)
        sent = true
      }
      if (!sent) {
        toast.error('Enter a Discord Webhook URL or Telegram Bot Token + Chat ID first')
      } else {
        toast.success('Test notification sent!')
      }
    } catch (err) {
      toast.error(err.message || 'Test notification failed')
    } finally {
      setTestingWebhook(false)
    }
  }

  useBodyScrollLock(Boolean(showLogoutConfirm))

  // Backblaze B2 Storage Nodes state
  const [b2Nodes, setB2Nodes] = useState([])
  const [loadingB2, setLoadingB2] = useState(false)
  const [testingB2, setTestingB2] = useState(false)
  const [showAppKey, setShowAppKey] = useState(false)
  const [showB2Help, setShowB2Help] = useState(false)
  const [helpProvider, setHelpProvider] = useState('b2')
  const [addProvider, setAddProvider] = useState('b2')
  const [migrateProvider, setMigrateProvider] = useState('b2')
  const [showAddB2Form, setShowAddB2Form] = useState(false)
  const [migrateSourceNode, setMigrateSourceNode] = useState(null)
  const [migrateMode, setMigrateMode] = useState('new')
  const [migrateExistingTargetId, setMigrateExistingTargetId] = useState('')
  const [migratingBucket, setMigratingBucket] = useState(false)
  const [bucketMigrateText, setBucketMigrateText] = useState('')
  const [migrateTargetForm, setMigrateTargetForm] = useState({
    label: '',
    endpoint: '',
    bucket_name: '',
    key_id: '',
    app_key: '',
    max_gb: '',
  })
  const [b2Form, setB2Form] = useState({
    label: '',
    endpoint: '',
    bucket_name: '',
    key_id: '',
    app_key: '',
    max_gb: '',
  })

  const tabs = [
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'b2', label: 'Storage Bucket B2/R2', icon: HardDrive },
    { id: 'security', label: 'Security', icon: Shield },
  ]

  useEffect(() => {
    if (profile?.id) {
      loadB2Nodes()
    }
  }, [profile?.id])

  async function loadB2Nodes() {
    setLoadingB2(true)
    try {
      const { data, error } = await supabase
        .from('storage_nodes')
        .select('id, owner_user_id, label, endpoint, region, bucket_name, max_bytes, used_bytes, is_active, created_at')
        .eq('owner_user_id', profile.id)
        .order('created_at', { ascending: true })
      if (!error) setB2Nodes(data || [])
    } catch (e) {
      console.warn('Could not load B2 nodes:', e)
    } finally {
      setLoadingB2(false)
    }
  }

  async function handleAddB2Node(e) {
    e.preventDefault()
    if (!b2Form.endpoint || !b2Form.bucket_name || !b2Form.key_id || !b2Form.app_key) {
      toast.error('Please fill in all Backblaze B2 fields.')
      return
    }
    setTestingB2(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      const proxyUrl = (import.meta.env.VITE_PROXY_URL || 'https://api.neofilestransfer.site').replace(/\/$/, '')

      const testRes = await fetch(`${proxyUrl}/storage-nodes/test`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          endpoint: b2Form.endpoint.trim(),
          bucket_name: b2Form.bucket_name.trim(),
          key_id: b2Form.key_id.trim(),
          app_key: b2Form.app_key.trim(),
        }),
      })
      const testData = await testRes.json()
      if (!testRes.ok || !testData.success) {
        throw new Error(testData.error || 'B2 connection test failed')
      }

      const maxGb = Math.max(1, Number(b2Form.max_gb) || 10)
      const { error: insertErr } = await supabase.from('storage_nodes').insert({
        owner_user_id: profile.id,
        is_platform_pool: false,
        provider: 'b2',
        label: b2Form.label.trim() || 'Backblaze B2',
        endpoint: testData.endpoint,
        region: testData.region,
        bucket_name: b2Form.bucket_name.trim(),
        key_id: b2Form.key_id.trim(),
        app_key: testData.encrypted_app_key || b2Form.app_key.trim(),
        max_bytes: Math.round(maxGb * 1024 * 1024 * 1024),
      })
      if (insertErr) throw insertErr

      toast.success('Backblaze B2 bucket connected & verified!')
      setB2Form({
        label: '',
        endpoint: '',
        bucket_name: '',
        key_id: '',
        app_key: '',
        max_gb: '',
      })
      setShowAddB2Form(false)
      await loadB2Nodes()
    } catch (err) {
      toast.error(formatErrorMessage(err))
    } finally {
      setTestingB2(false)
    }
  }

  async function handleDeleteB2Node(node) {
    if (b2Nodes.length <= 1) {
      toast.error('Minimum 1 connected bucket is required. Use "Change & Migrate" to switch buckets.')
      return
    }
    if ((Number(node.used_bytes) || 0) > 0) {
      toast.error('This bucket contains files. Use "Change & Migrate" to move files safely first.')
      return
    }
    try {
      const { count: fileCount } = await supabase
        .from('shared_files')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', profile.id)
        .eq('storage_node_id', node.id)
      if ((fileCount || 0) > 0) {
        toast.error('This bucket still has files linked to it. Use "Change & Migrate" first.')
        return
      }
      const { error } = await supabase
        .from('storage_nodes')
        .delete()
        .eq('id', node.id)
        .eq('owner_user_id', profile.id)
      if (error) throw error
      toast.success('Empty storage bucket removed')
      setB2Nodes(prev => prev.filter(n => n.id !== node.id))
    } catch (err) {
      toast.error(formatErrorMessage(err))
    }
  }

  async function handleChangeAndMigrateBucket(e) {
    e.preventDefault()
    if (!migrateSourceNode) return

    const otherNodes = b2Nodes.filter(n => n.id !== migrateSourceNode.id)
    const useExisting = migrateMode === 'existing' && otherNodes.length > 0

    if (useExisting) {
      if (!migrateExistingTargetId) {
        toast.error('Please select a target bucket.')
        return
      }
    } else if (!migrateTargetForm.endpoint || !migrateTargetForm.bucket_name || !migrateTargetForm.key_id || !migrateTargetForm.app_key) {
      toast.error('Please fill in all new Backblaze B2 credentials.')
      return
    }

    setMigratingBucket(true)
    setBucketMigrateText(useExisting ? 'Starting migration to selected bucket...' : 'Testing new Backblaze B2 credentials...')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      const proxyUrl = (import.meta.env.VITE_PROXY_URL || 'https://api.neofilestransfer.site').replace(/\/$/, '')

      let targetNode = null
      if (useExisting) {
        targetNode = otherNodes.find(n => n.id === migrateExistingTargetId)
        if (!targetNode) throw new Error('Selected target bucket not found.')
      } else {
        // 1. Test new B2 credentials
        const testRes = await fetch(`${proxyUrl}/storage-nodes/test`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: migrateTargetForm.endpoint.trim(),
            bucket_name: migrateTargetForm.bucket_name.trim(),
            key_id: migrateTargetForm.key_id.trim(),
            app_key: migrateTargetForm.app_key.trim(),
          }),
        })
        const testData = await testRes.json()
        if (!testRes.ok || !testData.success) {
          throw new Error(testData.error || 'New B2 bucket connection test failed')
        }

        // 2. Save new target B2 bucket
        const maxGb = Math.max(1, Number(migrateTargetForm.max_gb) || 10)
        const { data: newNode, error: insertErr } = await supabase
          .from('storage_nodes')
          .insert({
            owner_user_id: profile.id,
            is_platform_pool: false,
            provider: 'b2',
            label: migrateTargetForm.label.trim() || 'Backblaze B2',
            endpoint: testData.endpoint,
            region: testData.region,
            bucket_name: migrateTargetForm.bucket_name.trim(),
            key_id: migrateTargetForm.key_id.trim(),
            app_key: testData.encrypted_app_key || migrateTargetForm.app_key.trim(),
            max_bytes: Math.round(maxGb * 1024 * 1024 * 1024),
          })
          .select()
          .single()
        if (insertErr) throw insertErr
        targetNode = newNode
      }

      // 3. Migrate all files & versions from old bucket to target bucket
      let migratedCount = 0
      while (true) {
        const stepRes = await fetch(`${proxyUrl}/b2/migrate-bucket/step`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source_node_id: migrateSourceNode.id,
            target_node_id: targetNode.id,
          }),
        })
        const stepData = await stepRes.json()
        if (!stepRes.ok) {
          throw new Error(stepData.error || 'Bucket migration step failed')
        }
        if (stepData.migrated_file) {
          migratedCount += 1
          setBucketMigrateText(`Migrated ${migratedCount}: ${stepData.migrated_file.file_name} (${stepData.remaining_files} left)`)
        }
        if (stepData.done) break
      }

      // 4. Remove now-empty old bucket record
      await supabase
        .from('storage_nodes')
        .delete()
        .eq('id', migrateSourceNode.id)
        .eq('owner_user_id', profile.id)

      toast.success(`All ${migratedCount} files migrated to ${targetNode.bucket_name} with zero link loss!`)
      setMigrateSourceNode(null)
      setMigrateMode('new')
      setMigrateExistingTargetId('')
      setMigrateTargetForm({
        label: '',
        endpoint: '',
        bucket_name: '',
        key_id: '',
        app_key: '',
        max_gb: '',
      })
      await loadB2Nodes()
    } catch (err) {
      toast.error(formatErrorMessage(err))
    } finally {
      setMigratingBucket(false)
      setBucketMigrateText('')
    }
  }

  async function saveProfile() {
    setSaving(true)
    try {
      const { error } = await supabase
        .from('user_profiles')
        .update({ name: displayName })
        .eq('id', profile.id)

      if (error) throw error
      toast.success('Profile updated')
      refreshProfile()
    } catch (err) {
      toast.error(formatErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  function handleSignOut() {
    setShowLogoutConfirm(true)
  }

  async function confirmSignOut() {
    await supabase.from('activity_logs').insert({
      user_id: profile?.id,
      action: 'logout',
      details: 'User logged out',
    })
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground font-['Space_Grotesk']">Settings</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Manage your profile, cloud storage nodes, and account preferences.
        </p>
      </div>

      {/* Segmented Pill Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 bg-muted/60 border border-border rounded-2xl w-fit">
        {tabs.map(tab => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition-all ${
                isActive
                  ? 'bg-card text-foreground shadow-sm border border-border'
                  : 'text-muted-foreground hover:text-foreground border border-transparent'
              }`}
            >
              <Icon size={16} className={isActive ? 'text-primary' : ''} />
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Profile Tab */}
      {activeTab === 'profile' && (
        <div className="space-y-6">
        <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 max-w-xl space-y-5">
          <div className="flex items-center gap-4 pb-5 border-b border-border">
            {profile?.avatar_url ? (
              <img
                src={profile.avatar_url}
                alt={displayName || 'Profile'}
                className="w-14 h-14 rounded-2xl object-cover ring-2 ring-primary/25 flex-shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-primary/15 border border-primary/25 text-primary flex items-center justify-center text-xl font-bold flex-shrink-0">
                {(displayName || profile?.email || 'U').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-foreground text-base truncate">{displayName || 'NeoFiles User'}</h3>
              <p className="text-xs text-muted-foreground truncate">{profile?.email}</p>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-primary/10 text-primary border border-primary/20 mt-1.5 capitalize">
                {profile?.role || 'user'}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground/90 mb-1.5">
              Display Name
            </label>
            <input
              type="text"
              className="input-field"
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground/90 mb-1.5">
              Email
            </label>
            <input
              type="email"
              className="input-field opacity-60 cursor-not-allowed"
              value={profile?.email || ''}
              disabled
            />
          </div>
          <button
            onClick={saveProfile}
            disabled={saving}
            className="btn-primary text-sm"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>

        {/* Download Webhook Notifications Card */}
        <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 max-w-xl space-y-4 mt-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5">
                <h3 className="font-semibold text-foreground flex items-center gap-2 text-base">
                  <Bell size={17} className="text-primary" /> Download Alerts (Discord / Telegram)
                </h3>
                <button
                  type="button"
                  onClick={() => setShowWebhookHelp(true)}
                  className="p-1 rounded-full text-muted-foreground hover:text-primary hover:bg-muted transition-colors"
                  title="How to get Discord Webhook or Telegram Bot Token"
                  aria-label="Download alerts setup guide"
                >
                  <HelpCircle size={16} />
                </button>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Get instant alerts whenever someone downloads one of your shared files.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={notifyOnDownload}
              onClick={() => setNotifyOnDownload(prev => !prev)}
              className="inline-flex items-center gap-2.5 cursor-pointer select-none flex-shrink-0"
            >
              <span className={`text-xs font-semibold ${notifyOnDownload ? 'text-primary' : 'text-muted-foreground'}`}>
                {notifyOnDownload ? 'ON' : 'OFF'}
              </span>
              <span
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 border ${
                  notifyOnDownload
                    ? 'bg-primary border-primary shadow-sm shadow-primary/30'
                    : 'bg-muted border-border'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 ${
                    notifyOnDownload ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-foreground/90 mb-1">
              Discord / Custom Webhook URL
            </label>
            <input
              type="url"
              placeholder="https://discord.com/api/webhooks/..."
              className="input-field text-sm"
              value={webhookUrl}
              onChange={e => setWebhookUrl(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-foreground/90 mb-1">
                Telegram Bot Token (Optional)
              </label>
              <input
                type="password"
                placeholder="123456:ABC-DEF..."
                className="input-field text-sm"
                value={telegramBotToken}
                onChange={e => setTelegramBotToken(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-foreground/90 mb-1">
                Telegram Chat ID (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. 987654321"
                className="input-field text-sm"
                value={telegramChatId}
                onChange={e => setTelegramChatId(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={saveWebhookSettings}
              disabled={savingWebhook}
              className="btn-primary text-sm"
            >
              {savingWebhook ? 'Saving...' : 'Save Alert Settings'}
            </button>
            <button
              type="button"
              onClick={testWebhookNotification}
              disabled={testingWebhook}
              className="btn-secondary text-sm flex items-center gap-1.5"
            >
              <Send size={14} /> {testingWebhook ? 'Sending...' : 'Send Test Alert'}
            </button>
          </div>
        </div>
        </div>
      )}

      {/* Backblaze B2 Storage Tab */}
      {activeTab === 'b2' && (
        <div className="space-y-6 max-w-2xl">
          <div className="card space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-foreground text-lg">Cloud Storage (Backblaze B2 / Cloudflare R2)</h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setShowB2Help(true)}
                    className="h-7 w-7 rounded-full text-muted-foreground hover:text-primary"
                    title="How to setup Backblaze B2 or Cloudflare R2"
                    aria-label="Cloud storage setup guide"
                  >
                    <HelpCircle size={16} />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Connect your own S3-compatible bucket: <strong>Backblaze B2</strong> (10 GB free, no card) or <strong>Cloudflare R2</strong> (10 GB free, unlimited egress). You can migrate between B2 and R2 anytime.
                </p>
              </div>
              {b2Nodes.length > 0 && (
                <Badge variant="success" className="shrink-0">
                  <Check size={12} className="mr-1" /> {b2Nodes.length} Connected
                </Badge>
              )}
            </div>

            {/* Connected Buckets List */}
            {loadingB2 ? (
              <p className="text-xs text-muted-foreground">Loading connected buckets...</p>
            ) : b2Nodes.length > 0 && (
              <div className="space-y-3">
                {b2Nodes.map(node => {
                  const pct = Math.min(100, Math.round(((Number(node.used_bytes) || 0) / (Number(node.max_bytes) || 1)) * 100))
                  return (
                    <div key={node.id} className="p-4 rounded-xl border border-border bg-muted/40 space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-foreground truncate">{node.label}</span>
                            <Badge variant="outline" className="text-[10px]">
                              {/\.r2\.cloudflarestorage\.com/i.test(node.endpoint || '') ? 'R2' : 'B2'}
                            </Badge>
                            <Badge variant="outline" className="text-[10px]">{node.bucket_name}</Badge>
                          </div>
                          <p className="text-[11px] text-muted-foreground truncate mt-0.5">{node.endpoint}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              const others = b2Nodes.filter(n => n.id !== node.id)
                              setMigrateSourceNode(node)
                              if (others.length > 0) {
                                setMigrateMode('existing')
                                setMigrateExistingTargetId(others[0].id)
                              } else {
                                setMigrateMode('new')
                                setMigrateExistingTargetId('')
                              }
                            }}
                            className="h-8 text-xs"
                            title="Change bucket & migrate all files safely"
                          >
                            <ArrowRightLeft size={13} /> Change & Migrate
                          </Button>
                          {b2Nodes.length > 1 && (Number(node.used_bytes) || 0) === 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDeleteB2Node(node)}
                              className="text-destructive hover:text-destructive shrink-0 h-8 w-8"
                              title="Remove empty bucket"
                            >
                              <Trash2 size={15} />
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-muted-foreground">
                          <span>Used: {formatFileSize(Number(node.used_bytes) || 0)}</span>
                          <span>Capacity: {formatFileSize(Number(node.max_bytes) || 0)} ({pct}%)</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                          <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {/* Add New B2 Bucket Form (shown directly if 0 buckets, or toggled via "+ Add Another Bucket") */}
            {b2Nodes.length > 0 && !showAddB2Form ? (
              <div className="pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAddB2Form(true)}
                >
                  <Plus size={14} /> Add Another Bucket
                </Button>
              </div>
            ) : (
            <form onSubmit={handleAddB2Node} className="space-y-4 pt-2 border-t border-border">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <Plus size={15} className="text-primary" /> Add Storage Bucket
                </h4>
                {b2Nodes.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowAddB2Form(false)}
                    className="h-7 text-xs text-muted-foreground"
                  >
                    Cancel
                  </Button>
                )}
              </div>

              <div className="flex gap-2 p-1 rounded-xl bg-muted border border-border">
                <button
                  type="button"
                  onClick={() => setAddProvider('b2')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    addProvider === 'b2'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Backblaze B2 (No Card)
                </button>
                <button
                  type="button"
                  onClick={() => setAddProvider('r2')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    addProvider === 'r2'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Cloudflare R2 (10 GB Free)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Label</label>
                  <Input
                    value={b2Form.label}
                    onChange={e => setB2Form(f => ({ ...f, label: e.target.value }))}
                    placeholder={addProvider === 'r2' ? 'My Cloudflare R2' : 'My Backblaze B2'}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Bucket Name</label>
                  <Input
                    value={b2Form.bucket_name}
                    onChange={e => setB2Form(f => ({ ...f, bucket_name: e.target.value }))}
                    placeholder="neo-files-bucket"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">S3 Endpoint</label>
                  <Input
                    value={b2Form.endpoint}
                    onChange={e => setB2Form(f => ({ ...f, endpoint: e.target.value }))}
                    placeholder={addProvider === 'r2' ? 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com' : 'https://s3.us-west-004.backblazeb2.com'}
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Max Storage (GB)</label>
                  <Input
                    type="number"
                    min="1"
                    placeholder={addProvider === 'r2' ? '9' : '10'}
                    value={b2Form.max_gb}
                    onChange={e => setB2Form(f => ({ ...f, max_gb: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    {addProvider === 'r2' ? 'Access Key ID' : 'Key ID (keyID)'}
                  </label>
                  <Input
                    value={b2Form.key_id}
                    onChange={e => setB2Form(f => ({ ...f, key_id: e.target.value }))}
                    placeholder="004xxxxxxxxxxxxxx"
                    className="font-mono text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Application Key</label>
                  <div className="relative">
                    <Input
                      type={showAppKey ? 'text' : 'password'}
                      value={b2Form.app_key}
                      onChange={e => setB2Form(f => ({ ...f, app_key: e.target.value }))}
                      placeholder="K004xxxxxxxxxxxxxx"
                      className="font-mono text-xs pr-9"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowAppKey(!showAppKey)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showAppKey ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              </div>

              <Button type="submit" disabled={testingB2} className="w-full sm:w-auto">
                {testingB2 ? (
                  <><RefreshCw size={14} className="animate-spin" /> Testing & Connecting...</>
                ) : (
                  <><CheckCircle2 size={14} /> Test & Connect Bucket</>
                )}
              </Button>
            </form>
            )}
          </div>
        </div>
      )}

      {/* Security Tab */}
      {activeTab === 'security' && (
        <div className="space-y-6 max-w-2xl">
          {/* Active Devices (Website + Android) */}
          <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold text-foreground flex items-center gap-2 text-base">
                  <Shield size={17} className="text-primary" /> Logged-in Devices (Website &amp; Android)
                </h3>
                <p className="text-xs text-muted-foreground mt-1">
                  View all browsers and Android devices signed into your account and log out any device remotely.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => loadActiveDevices()}
                  className="p-2 rounded-xl bg-muted/60 hover:bg-muted border border-border text-muted-foreground hover:text-foreground transition-colors"
                  title="Refresh devices"
                >
                  <RefreshCw size={14} className={loadingDevices ? 'animate-spin' : ''} />
                </button>
                {activeDevices.filter(d => d.session_key !== currentSessionKey).length > 0 && (
                  <button
                    type="button"
                    onClick={revokeAllOtherDevices}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-colors"
                  >
                    Log Out Others
                  </button>
                )}
              </div>
            </div>

            {loadingDevices ? (
              <div className="py-6 text-center text-xs text-muted-foreground">Loading active devices...</div>
            ) : activeDevices.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground">
                No active device records yet (run migration 038 if missing).
              </div>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                {activeDevices.map(device => {
                  const isCurrent = device.session_key === currentSessionKey
                  const isAndroid = device.platform === 'android'
                  return (
                    <div key={device.id} className="p-3.5 flex items-center justify-between gap-3 bg-card hover:bg-muted/30 transition-colors">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 border ${
                          isAndroid
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                            : 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20'
                        }`}>
                          {isAndroid ? <Smartphone size={18} /> : <Monitor size={18} />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-semibold text-foreground truncate">{device.device_name}</p>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                              isAndroid ? 'bg-emerald-500/15 text-emerald-400' : 'bg-indigo-500/15 text-indigo-400'
                            }`}>
                              {isAndroid ? 'Android' : 'Website'}
                            </span>
                            {isCurrent && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/15 text-primary border border-primary/25">
                                This Device
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Last active: {new Date(device.last_active_at).toLocaleString()}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => revokeDeviceSession(device)}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-colors flex-shrink-0 flex items-center gap-1"
                      >
                        <LogOut size={13} /> Log Out
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Account Security Summary */}
          <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 space-y-4">
            <h3 className="font-semibold text-foreground">Account Security</h3>
            <p className="text-sm text-muted-foreground">
              Your account is secured with Google OAuth. No automatic idle logout is enforced.
            </p>
            <div className="space-y-2 text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <Check size={16} className="text-green-400" />
                Google OAuth Authentication
              </div>
              <div className="flex items-center gap-2">
                <Check size={16} className="text-green-400" />
                Multi-Device Session Control
              </div>
              <div className="flex items-center gap-2">
                <Check size={16} className="text-green-400" />
                Row Level Security (RLS)
              </div>
            </div>
            <hr className="border-border" />
            <button
              onClick={handleSignOut}
              className="btn-danger flex items-center gap-2 text-sm"
            >
              <LogOut size={16} /> Sign Out This Device
            </button>
          </div>
        </div>
      )}

      {/* Download Alerts Setup Guide Dialog (Discord & Telegram) */}
      <Dialog open={showWebhookHelp} onOpenChange={setShowWebhookHelp}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <HelpCircle size={18} className="text-primary" /> How to Setup Download Alerts
            </DialogTitle>
            <DialogDescription>
              Receive instant notifications on Discord or Telegram whenever someone downloads your shared files.
            </DialogDescription>
          </DialogHeader>

          <div className="flex gap-2 p-1 rounded-xl bg-muted border border-border">
            <button
              type="button"
              onClick={() => setWebhookHelpTab('discord')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                webhookHelpTab === 'discord'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Discord Webhook
            </button>
            <button
              type="button"
              onClick={() => setWebhookHelpTab('telegram')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                webhookHelpTab === 'telegram'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Telegram Bot
            </button>
          </div>

          {webhookHelpTab === 'discord' ? (
            <div className="space-y-3 text-xs leading-relaxed">
              <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
                <p className="font-semibold text-foreground">1. Open Discord Channel Settings</p>
                <p className="text-muted-foreground">
                  Open your Discord Server, click the <strong>⚙️ Edit Channel</strong> icon next to any text channel, and go to <strong>Integrations → Webhooks</strong>.
                </p>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
                <p className="font-semibold text-foreground">2. Create &amp; Copy Webhook URL</p>
                <p className="text-muted-foreground">
                  Click <strong>New Webhook</strong>, give it a name (e.g. <em>NeoFiles Alerts</em>), and click <strong>Copy Webhook URL</strong>.
                </p>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
                <p className="font-semibold text-foreground">3. Paste, Enable &amp; Test</p>
                <p className="text-muted-foreground">
                  Paste the URL into <strong>Discord / Custom Webhook URL</strong>, turn the switch <strong>ON</strong>, click <strong>Save Alert Settings</strong>, and click <strong>Send Test Alert</strong>.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-xs leading-relaxed">
              <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
                <p className="font-semibold text-foreground">1. Create a Bot via @BotFather</p>
                <p className="text-muted-foreground">
                  Open Telegram, search for <strong>@BotFather</strong>, send <code className="text-primary">/newbot</code>, and follow the steps to get your <strong>Bot Token</strong> (e.g. <code className="text-primary">123456:ABC-DEF...</code>).
                </p>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
                <p className="font-semibold text-foreground">2. Start Your New Bot</p>
                <p className="text-muted-foreground">
                  Open your newly created bot in Telegram and tap <strong>Start</strong> (or send <code className="text-primary">/start</code>) so it has permission to message you.
                </p>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
                <p className="font-semibold text-foreground">3. Get Your Chat ID via @userinfobot</p>
                <p className="text-muted-foreground">
                  Search for <strong>@userinfobot</strong> on Telegram and send any message — it will reply with your numeric <strong>Id</strong> (e.g. <code className="text-primary">987654321</code>).
                </p>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
                <p className="font-semibold text-foreground">4. Paste, Enable &amp; Test</p>
                <p className="text-muted-foreground">
                  Paste both <strong>Bot Token</strong> and <strong>Chat ID</strong>, turn the switch <strong>ON</strong>, click <strong>Save Alert Settings</strong>, and test with <strong>Send Test Alert</strong>.
                </p>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" onClick={() => setShowWebhookHelp(false)}>
              Got it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Storage Setup Guide Dialog (Backblaze B2 & Cloudflare R2) */}
      <Dialog open={showB2Help} onOpenChange={setShowB2Help}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <HelpCircle size={18} className="text-primary" /> How to Setup Storage (Free 10 GB)
            </DialogTitle>
            <DialogDescription>
              Choose Backblaze B2 (no card) or Cloudflare R2 (unlimited egress) and follow these 4 steps.
            </DialogDescription>
          </DialogHeader>

          <div className="flex gap-2 p-1 rounded-xl bg-muted border border-border">
            <button
              type="button"
              onClick={() => setHelpProvider('b2')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                helpProvider === 'b2'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Backblaze B2 (No Card)
            </button>
            <button
              type="button"
              onClick={() => setHelpProvider('r2')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                helpProvider === 'r2'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Cloudflare R2 (10 GB Free)
            </button>
          </div>

          {helpProvider === 'b2' ? (
          <div className="space-y-3 text-xs leading-relaxed">
            <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
              <p className="font-semibold text-foreground">1. Create a Free Backblaze B2 Account</p>
              <p className="text-muted-foreground">
                Go to <strong>backblaze.com</strong> and sign up for <strong>B2 Cloud Storage</strong> (10 GB free, no credit card required).
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
              <p className="font-semibold text-foreground">2. Create a Private Bucket</p>
              <p className="text-muted-foreground">
                Open <strong>Buckets → Create a Bucket</strong>, enter a unique <strong>Bucket Name</strong>, and keep <strong>Files in Bucket are: Private</strong>.
              </p>
              <p className="text-muted-foreground">
                Copy the <strong>Endpoint</strong> shown on your bucket card (example: <code className="text-primary">https://s3.us-west-004.backblazeb2.com</code>).
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
              <p className="font-semibold text-foreground">3. Create an Application Key</p>
              <p className="text-muted-foreground">
                Go to <strong>Application Keys → Add a New Application Key</strong>. Select your new bucket under <strong>Allow access to Bucket(s)</strong> and set Type of Access to <strong>Read and Write</strong>.
              </p>
              <p className="text-muted-foreground">
                Copy both <strong>keyID</strong> and <strong>applicationKey</strong> immediately (the secret key is shown only once).
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
              <p className="font-semibold text-foreground">4. Connect in Neo Files Transfer</p>
              <p className="text-muted-foreground">
                Select <strong>Backblaze B2</strong>, paste your <strong>Bucket Name</strong>, <strong>S3 Endpoint</strong>, <strong>Key ID</strong>, and <strong>Application Key</strong>, then click <strong>Test & Connect Bucket</strong>.
              </p>
            </div>
          </div>
          ) : (
          <div className="space-y-3 text-xs leading-relaxed">
            <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
              <p className="font-semibold text-foreground">1. Enable Cloudflare R2</p>
              <p className="text-muted-foreground">
                Open <strong>dash.cloudflare.com → R2 Object Storage</strong> (10 GB/month free storage, 10M free downloads, $0 egress; requires card verification).
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
              <p className="font-semibold text-foreground">2. Create an R2 Bucket</p>
              <p className="text-muted-foreground">
                Click <strong>+ Create bucket</strong>, enter a <strong>Bucket Name</strong>, and copy the <strong>S3 API Endpoint</strong> from Bucket Settings (example: <code className="text-primary">https://&lt;ACCOUNT_ID&gt;.r2.cloudflarestorage.com</code>).
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
              <p className="font-semibold text-foreground">3. Create an R2 API Token</p>
              <p className="text-muted-foreground">
                Go to <strong>R2 → Manage R2 API Tokens → Create API Token</strong>. Select <strong>Object Read &amp; Write</strong> and apply it to your bucket.
              </p>
              <p className="text-muted-foreground">
                Copy both <strong>Access Key ID</strong> and <strong>Secret Access Key</strong> (shown only once).
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1">
              <p className="font-semibold text-foreground">4. Connect or Migrate in Neo Files Transfer</p>
              <p className="text-muted-foreground">
                Select <strong>Cloudflare R2</strong>, paste your <strong>Bucket Name</strong>, <strong>S3 Endpoint</strong>, <strong>Access Key ID</strong>, and <strong>Secret Access Key</strong> (set Max Storage to <strong>9 GB</strong> to stay safely in the 10 GB free tier).
              </p>
            </div>
          </div>
          )}

          <DialogFooter>
            <Button type="button" onClick={() => setShowB2Help(false)}>
              Got it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Change & Migrate Storage Bucket Dialog */}
      <Dialog open={Boolean(migrateSourceNode)} onOpenChange={(open) => { if (!open && !migratingBucket) setMigrateSourceNode(null) }}>
        <DialogContent className="max-w-lg" showCloseButton={!migratingBucket}>
          <DialogHeader>
            <DialogTitle>Change & Migrate Storage Bucket</DialogTitle>
            <DialogDescription>
              Migrate seamlessly between Backblaze B2 and Cloudflare R2. All files & versions from{' '}
              <strong>{migrateSourceNode?.bucket_name}</strong> will be moved with zero link loss.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleChangeAndMigrateBucket} className="space-y-4">
            {b2Nodes.filter(n => n.id !== migrateSourceNode?.id).length > 0 && (
              <div className="flex gap-2 p-1 rounded-xl bg-muted border border-border">
                <button
                  type="button"
                  disabled={migratingBucket}
                  onClick={() => setMigrateMode('existing')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    migrateMode === 'existing'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Existing Connected Bucket
                </button>
                <button
                  type="button"
                  disabled={migratingBucket}
                  onClick={() => setMigrateMode('new')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    migrateMode === 'new'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  New B2 / R2 Bucket
                </button>
              </div>
            )}

            {migrateMode === 'existing' && b2Nodes.filter(n => n.id !== migrateSourceNode?.id).length > 0 ? (
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">Select Target Bucket</label>
                <select
                  value={migrateExistingTargetId}
                  onChange={e => setMigrateExistingTargetId(e.target.value)}
                  disabled={migratingBucket}
                  className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  required
                >
                  {b2Nodes
                    .filter(n => n.id !== migrateSourceNode?.id)
                    .map(n => {
                      const freeBytes = Math.max(0, (Number(n.max_bytes) || 0) - (Number(n.used_bytes) || 0))
                      return (
                        <option key={n.id} value={n.id}>
                          {n.label} ({n.bucket_name}) — {formatFileSize(freeBytes)} free
                        </option>
                      )
                    })}
                </select>
              </div>
            ) : (
            <div className="space-y-3">
              <div className="flex gap-2 p-1 rounded-xl bg-muted border border-border">
                <button
                  type="button"
                  disabled={migratingBucket}
                  onClick={() => setMigrateProvider('b2')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    migrateProvider === 'b2'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Backblaze B2
                </button>
                <button
                  type="button"
                  disabled={migratingBucket}
                  onClick={() => setMigrateProvider('r2')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    migrateProvider === 'r2'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Cloudflare R2
                </button>
              </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">New Label</label>
                <Input
                  value={migrateTargetForm.label}
                  onChange={e => setMigrateTargetForm(f => ({ ...f, label: e.target.value }))}
                  placeholder={migrateProvider === 'r2' ? 'New Cloudflare R2' : 'New Backblaze B2'}
                  disabled={migratingBucket}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">New Bucket Name</label>
                <Input
                  value={migrateTargetForm.bucket_name}
                  onChange={e => setMigrateTargetForm(f => ({ ...f, bucket_name: e.target.value }))}
                  placeholder="new-bucket-name"
                  disabled={migratingBucket}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">S3 Endpoint</label>
                <Input
                  value={migrateTargetForm.endpoint}
                  onChange={e => setMigrateTargetForm(f => ({ ...f, endpoint: e.target.value }))}
                  placeholder={migrateProvider === 'r2' ? 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com' : 'https://s3.us-west-004.backblazeb2.com'}
                  disabled={migratingBucket}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Max Storage (GB)</label>
                <Input
                  type="number"
                  min="1"
                  placeholder={migrateProvider === 'r2' ? '9' : '10'}
                  value={migrateTargetForm.max_gb}
                  onChange={e => setMigrateTargetForm(f => ({ ...f, max_gb: e.target.value }))}
                  disabled={migratingBucket}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  {migrateProvider === 'r2' ? 'Access Key ID' : 'New Key ID'}
                </label>
                <Input
                  value={migrateTargetForm.key_id}
                  onChange={e => setMigrateTargetForm(f => ({ ...f, key_id: e.target.value }))}
                  className="font-mono text-xs"
                  disabled={migratingBucket}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  {migrateProvider === 'r2' ? 'Secret Access Key' : 'New Application Key'}
                </label>
                <Input
                  type="password"
                  value={migrateTargetForm.app_key}
                  onChange={e => setMigrateTargetForm(f => ({ ...f, app_key: e.target.value }))}
                  className="font-mono text-xs"
                  disabled={migratingBucket}
                  required
                />
              </div>
            </div>
            </div>
            )}

            {migratingBucket && (
              <div className="p-3 rounded-lg border border-border bg-muted/50 text-xs text-foreground flex items-center gap-2">
                <RefreshCw size={14} className="animate-spin text-primary shrink-0" />
                <span className="truncate">{bucketMigrateText || 'Migrating files...'}</span>
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setMigrateSourceNode(null)}
                disabled={migratingBucket}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={migratingBucket}>
                {migratingBucket ? 'Migrating...' : 'Verify & Migrate All Files'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Sign Out Confirmation Modal */}
      <LogoutConfirmModal
        isOpen={showLogoutConfirm}
        onClose={() => setShowLogoutConfirm(false)}
        onConfirm={confirmSignOut}
      />
    </div>
  )
}
