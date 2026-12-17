import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../services/supabase'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { 
  User, Shield, LogOut, Check,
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
  const { profile, signOut, refreshProfile } = useAuth()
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
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)

  useBodyScrollLock(Boolean(showLogoutConfirm))

  // Backblaze B2 Storage Nodes state
  const [b2Nodes, setB2Nodes] = useState([])
  const [loadingB2, setLoadingB2] = useState(false)
  const [testingB2, setTestingB2] = useState(false)
  const [showAppKey, setShowAppKey] = useState(false)
  const [showB2Help, setShowB2Help] = useState(false)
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
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-foreground text-lg">Backblaze B2 Cloud Storage</h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setShowB2Help(true)}
                    className="h-7 w-7 rounded-full text-muted-foreground hover:text-primary"
                    title="How to setup Backblaze B2"
                    aria-label="Backblaze B2 setup guide"
                  >
                    <HelpCircle size={16} />
                  </Button>
                </div>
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
                  <Plus size={15} className="text-primary" /> Add Backblaze B2 Bucket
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
                    placeholder="10"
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
            )}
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

      {/* Backblaze B2 Setup Guide Dialog */}
      <Dialog open={showB2Help} onOpenChange={setShowB2Help}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <HelpCircle size={18} className="text-primary" /> How to Setup Backblaze B2 (Free 10 GB)
            </DialogTitle>
            <DialogDescription>
              Follow these 4 simple steps to get your Bucket Name, S3 Endpoint, Key ID, and Application Key.
            </DialogDescription>
          </DialogHeader>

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
                Paste your <strong>Bucket Name</strong>, <strong>S3 Endpoint</strong>, <strong>Key ID</strong>, and <strong>Application Key</strong> in the form and click <strong>Test & Connect Bucket</strong>.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" onClick={() => setShowB2Help(false)}>
              Got it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Change & Migrate Backblaze B2 Bucket Dialog */}
      <Dialog open={Boolean(migrateSourceNode)} onOpenChange={(open) => { if (!open && !migratingBucket) setMigrateSourceNode(null) }}>
        <DialogContent className="max-w-lg" showCloseButton={!migratingBucket}>
          <DialogHeader>
            <DialogTitle>Change & Migrate Backblaze B2 Bucket</DialogTitle>
            <DialogDescription>
              Enter your new Backblaze B2 credentials. All files & versions from{' '}
              <strong>{migrateSourceNode?.bucket_name}</strong> will be moved seamlessly with zero link loss.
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
                  New Backblaze B2 Bucket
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">New Label</label>
                <Input
                  value={migrateTargetForm.label}
                  onChange={e => setMigrateTargetForm(f => ({ ...f, label: e.target.value }))}
                  placeholder="New Backblaze B2"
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
                  placeholder="https://s3.us-west-004.backblazeb2.com"
                  disabled={migratingBucket}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Max Storage (GB)</label>
                <Input
                  type="number"
                  min="1"
                  placeholder="10"
                  value={migrateTargetForm.max_gb}
                  onChange={e => setMigrateTargetForm(f => ({ ...f, max_gb: e.target.value }))}
                  disabled={migratingBucket}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">New Key ID</label>
                <Input
                  value={migrateTargetForm.key_id}
                  onChange={e => setMigrateTargetForm(f => ({ ...f, key_id: e.target.value }))}
                  className="font-mono text-xs"
                  disabled={migratingBucket}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">New Application Key</label>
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
