import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../services/supabase'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { 
  User, Shield, LogOut, Check,
  RefreshCw, CheckCircle2, HardDrive, Plus, Trash2, Eye, EyeOff
} from 'lucide-react'
import { formatErrorMessage, formatFileSize } from '../utils/helpers'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import LogoutConfirmModal from '../components/LogoutConfirmModal'

export default function SettingsPage() {
  const { profile, signOut, refreshProfile } = useAuth()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState('profile')
  const [displayName, setDisplayName] = useState(profile?.name || '')
  const [saving, setSaving] = useState(false)
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)

  useBodyScrollLock(Boolean(showLogoutConfirm))

  // Backblaze B2 Storage Nodes state
  const [b2Nodes, setB2Nodes] = useState([])
  const [loadingB2, setLoadingB2] = useState(false)
  const [testingB2, setTestingB2] = useState(false)
  const [showAppKey, setShowAppKey] = useState(false)
  const [b2Form, setB2Form] = useState({
    label: 'My Backblaze B2',
    endpoint: 'https://s3.us-west-004.backblazeb2.com',
    bucket_name: '',
    key_id: '',
    app_key: '',
    max_gb: '10',
  })

  const tabs = [
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'b2', label: 'Backblaze B2', icon: HardDrive },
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
        .select('*')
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
        app_key: b2Form.app_key.trim(),
        max_bytes: Math.round(maxGb * 1024 * 1024 * 1024),
      })
      if (insertErr) throw insertErr

      toast.success('Backblaze B2 bucket connected & verified!')
      setB2Form({
        label: 'My Backblaze B2',
        endpoint: testData.endpoint,
        bucket_name: '',
        key_id: '',
        app_key: '',
        max_gb: '10',
      })
      await loadB2Nodes()
    } catch (err) {
      toast.error(formatErrorMessage(err))
    } finally {
      setTestingB2(false)
    }
  }

  async function handleDeleteB2Node(nodeId) {
    try {
      const { error } = await supabase
        .from('storage_nodes')
        .delete()
        .eq('id', nodeId)
        .eq('owner_user_id', profile.id)
      if (error) throw error
      toast.success('Storage bucket removed')
      setB2Nodes(prev => prev.filter(n => n.id !== nodeId))
    } catch (err) {
      toast.error(formatErrorMessage(err))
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
      <h1 className="text-2xl font-bold text-gray-100 font-['Space_Grotesk']">Settings</h1>

      {/* Tabs */}
      <div className="flex border-b border-dark-400 gap-4">
        {tabs.map(tab => {
          const Icon = tab.icon
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`pb-3 px-1 text-sm font-medium flex items-center gap-2 border-b-2 transition-colors ${
                activeTab === tab.id
                  ? 'border-indigo-500 text-indigo-400'
                  : 'border-transparent text-gray-400 hover:text-gray-300'
              }`}
            >
              <Icon size={16} />
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Profile Tab */}
      {activeTab === 'profile' && (
        <div className="card max-w-lg space-y-4">
          <h3 className="font-semibold text-gray-100">Profile Information</h3>
          <div>
            <label className="block text-sm font-medium text-gray-200 mb-1">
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
            <label className="block text-sm font-medium text-gray-200 mb-1">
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
      )}

      {/* Backblaze B2 Storage Tab */}
      {activeTab === 'b2' && (
        <div className="space-y-6 max-w-2xl">
          <div className="card space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-semibold text-foreground text-lg">Backblaze B2 Cloud Storage</h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Connect your own Backblaze B2 S3-compatible bucket (10 GB free, no card required). New uploads will stream directly to B2 with 0-egress Cloudflare delivery.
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
                            <Badge variant="outline" className="text-[10px]">{node.bucket_name}</Badge>
                          </div>
                          <p className="text-[11px] text-muted-foreground truncate mt-0.5">{node.endpoint}</p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDeleteB2Node(node.id)}
                          className="text-destructive hover:text-destructive shrink-0"
                          title="Remove bucket"
                        >
                          <Trash2 size={15} />
                        </Button>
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

            {/* Add New B2 Bucket Form */}
            <form onSubmit={handleAddB2Node} className="space-y-4 pt-2 border-t border-border">
              <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Plus size={15} className="text-primary" /> Add Backblaze B2 Bucket
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Label</label>
                  <Input
                    value={b2Form.label}
                    onChange={e => setB2Form(f => ({ ...f, label: e.target.value }))}
                    placeholder="My Backblaze B2"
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
                    placeholder="https://s3.us-west-004.backblazeb2.com"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Max Storage (GB)</label>
                  <Input
                    type="number"
                    min="1"
                    value={b2Form.max_gb}
                    onChange={e => setB2Form(f => ({ ...f, max_gb: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Key ID (keyID)</label>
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
          </div>
        </div>
      )}

      {/* Security Tab */}
      {activeTab === 'security' && (
        <div className="card max-w-lg space-y-4">
          <h3 className="font-semibold text-gray-100">Security</h3>
          <p className="text-sm text-gray-500">
            Your account is secured with Google OAuth. Sessions are managed by Supabase Authentication.
          </p>
          <div className="space-y-2 text-sm text-gray-300">
            <div className="flex items-center gap-2">
              <Check size={16} className="text-green-400" />
              Google OAuth Authentication
            </div>
            <div className="flex items-center gap-2">
              <Check size={16} className="text-green-400" />
              JWT Session Management
            </div>
            <div className="flex items-center gap-2">
              <Check size={16} className="text-green-400" />
              Row Level Security (RLS)
            </div>
          </div>
          <hr className="border-dark-400" />
          <button
            onClick={handleSignOut}
            className="btn-danger flex items-center gap-2 text-sm"
          >
            <LogOut size={16} /> Sign Out
          </button>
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
