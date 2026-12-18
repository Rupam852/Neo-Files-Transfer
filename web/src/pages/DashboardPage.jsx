import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../services/supabase'
import { Files, Share2, Globe, Download, FolderOpen, X, Copy, Check, ExternalLink, HardDrive, Star, AlertTriangle } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'react-hot-toast'
import { formatFileSize } from '../utils/helpers'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

export default function DashboardPage({ onNavigate }) {
  const { user, profile } = useAuth()
  const navigate = useNavigate()

  function goTo(path) {
    if (onNavigate) {
      const cleanPath = path.split('?')[0]
      const tab = cleanPath.split('/').pop() || 'dashboard'
      if (path.includes('?')) navigate(path)
      onNavigate(tab)
    } else {
      navigate(path)
    }
  }

  const [stats, setStats] = useState({
    totalFiles: 0,
    sharedFiles: 0,
    publicLinks: 0,
    totalDownloads: 0,
  })
  const [loading, setLoading] = useState(true)
  const [downloadFilesList, setDownloadFilesList] = useState([])
  const [showDownloadsModal, setShowDownloadsModal] = useState(false)
  const [copiedId, setCopiedId] = useState(null)
  const [hasB2Bucket, setHasB2Bucket] = useState(true)
  const [storageNodes, setStorageNodes] = useState([])
  const [starredFiles, setStarredFiles] = useState([])
  const [showB2SetupModal, setShowB2SetupModal] = useState(false)

  useEffect(() => {
    async function loadStats() {
      if (!user) return
      try {
        const [{ data: files }, { data: nodesData }] = await Promise.all([
          supabase
            .from('shared_files')
            .select('*')
            .eq('user_id', user.id),
          supabase
            .from('storage_nodes')
            .select('id, label, bucket_name, endpoint, used_bytes, max_bytes')
            .eq('owner_user_id', user.id)
            .eq('is_active', true),
        ])

        const nodes = nodesData || []
        setStorageNodes(nodes)
        const connected = nodes.length > 0
        setHasB2Bucket(connected)
        if (!connected && !sessionStorage.getItem('neo_b2_prompt_dismissed')) {
          setShowB2SetupModal(true)
        }

        if (files) {
          const sumDownloads = files.reduce((acc, f) => acc + (f.download_count || 0), 0)
          setStats({
            totalFiles: files.filter(f => !f.is_folder).length,
            sharedFiles: files.filter(f => f.unique_share_hash !== null).length,
            publicLinks: files.filter(f => f.sharing_status === 'public' && f.unique_share_hash !== null).length,
            totalDownloads: sumDownloads,
          })

          // Filter files that have generated share links or downloads > 0
          const trackedFiles = files
            .filter(f => f.unique_share_hash !== null || (f.download_count || 0) > 0)
            .sort((a, b) => (b.download_count || 0) - (a.download_count || 0))

          setDownloadFilesList(trackedFiles)
          setStarredFiles(files.filter(f => f.is_starred && !f.deleted_at).slice(0, 6))
        }
      } catch (err) {
        console.error(err)
      } finally {
        setLoading(false)
      }
    }
    loadStats()
  }, [user])

  function copyShareLink(hash, id) {
    const link = `${window.location.origin}/s/${hash}`
    navigator.clipboard.writeText(link)
    setCopiedId(id)
    toast.success('Share link copied!')
    setTimeout(() => setCopiedId(null), 2000)
  }

  function goToB2Settings() {
    setShowB2SetupModal(false)
    navigate('/dashboard/settings?tab=b2')
    if (onNavigate) onNavigate('settings')
  }

  function dismissB2Modal() {
    sessionStorage.setItem('neo_b2_prompt_dismissed', '1')
    setShowB2SetupModal(false)
  }

  return (
    <div className="space-y-6">
      {/* Welcome */}
      <div>
        <h1 className="text-2xl font-bold text-gray-50">
          Welcome, {profile?.name || 'User'}
        </h1>
        <p className="text-gray-400 text-sm mt-1">
          Manage your files and share links from your dashboard.
        </p>
      </div>

      {/* Backblaze B2 Bucket Warning Banner */}
      {!hasB2Bucket && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-center gap-3">
          <HardDrive size={20} className="text-amber-500 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">Backblaze B2 bucket not connected</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Please connect a Backblaze B2 bucket before using Neo Files Transfer features.
            </p>
          </div>
          <Button type="button" size="sm" onClick={goToB2Settings}>
            Go to B2 Settings
          </Button>
        </div>
      )}

      {/* Stats Grid (2x2 on mobile, 4 cols on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          icon={Files}
          label="Total Files"
          value={stats.totalFiles}
          color="blue"
          loading={loading}
          onClick={() => goTo('/dashboard/files')}
          hint="Click to view files"
        />
        <StatCard
          icon={Share2}
          label="Shared Files"
          value={stats.sharedFiles}
          color="purple"
          loading={loading}
          onClick={() => goTo('/dashboard/shared')}
          hint="Click to view shared links"
        />
        <StatCard
          icon={Globe}
          label="Public Links"
          value={stats.publicLinks}
          color="green"
          loading={loading}
          onClick={() => goTo('/dashboard/shared')}
          hint="Click to view public links"
        />
        <StatCard
          icon={Download}
          label="Downloads"
          value={stats.totalDownloads}
          color="orange"
          loading={loading}
          onClick={() => setShowDownloadsModal(true)}
          hint="Click for download counts"
        />
      </div>

      {/* Connected Storage Overview Card */}
      {storageNodes.length > 0 && (
        <div className="card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-foreground flex items-center gap-2 text-sm sm:text-base">
              <HardDrive size={18} className="text-primary" /> Connected Cloud Storage
            </h2>
            <button
              type="button"
              onClick={() => goTo('/dashboard/settings?tab=b2')}
              className="text-xs font-semibold text-primary hover:underline"
            >
              Manage Buckets
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {storageNodes.map(node => {
              const used = Number(node.used_bytes) || 0
              const max = Number(node.max_bytes) || 1
              const pct = Math.min(100, Math.round((used / max) * 100))
              const isR2 = /\.r2\.cloudflarestorage\.com/i.test(node.endpoint || '')
              return (
                <div key={node.id} className="p-3.5 rounded-xl bg-muted/50 border border-border space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-foreground truncate">{node.label}</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-primary/10 text-primary border border-primary/20">
                        {isR2 ? 'R2' : 'B2'}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground font-medium shrink-0">{pct}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                    <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>Used: {formatFileSize(used)}</span>
                    <span>Capacity: {formatFileSize(max)}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Pinned / Starred Files */}
      {starredFiles.length > 0 && (
        <div className="card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-foreground flex items-center gap-2 text-sm sm:text-base">
              <Star size={17} className="text-amber-400 fill-amber-400" /> Pinned Files
            </h2>
            <button
              type="button"
              onClick={() => goTo('/dashboard/files')}
              className="text-xs font-semibold text-primary hover:underline"
            >
              View All
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {starredFiles.map(file => (
              <button
                key={file.id}
                type="button"
                onClick={() => goTo('/dashboard/files')}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/50 hover:bg-muted border border-border transition-colors text-left"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground truncate">{file.file_name}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {file.is_folder ? 'Folder' : formatFileSize(file.file_size || 0)}
                    {file.file_tag ? ` • ${file.file_tag}` : ''}
                  </p>
                </div>
                <Star size={14} className="text-amber-400 fill-amber-400 flex-shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Quick Actions */}
      <div className="card">
        <h2 className="font-semibold text-foreground mb-4">Quick Actions</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <button
            onClick={() => goTo('/dashboard/files')}
            className="flex flex-col items-center gap-2 p-4 rounded-xl border border-dark-400 hover:bg-dark-500 transition-colors"
          >
            <div className="w-10 h-10 bg-dark-500 border-dark-400 hover:bg-dark-400 rounded-lg flex items-center justify-center">
              <Files size={20} className="text-blue-400" />
            </div>
            <span className="text-sm font-medium text-foreground">My Files</span>
          </button>
          <button
            onClick={() => goTo('/dashboard/shared')}
            className="flex flex-col items-center gap-2 p-4 rounded-xl border border-dark-400 hover:bg-dark-500 transition-colors"
          >
            <div className="w-10 h-10 bg-dark-500 border-dark-400 rounded-lg flex items-center justify-center">
              <Share2 size={20} className="text-purple-400" />
            </div>
            <span className="text-sm font-medium text-foreground">Shared</span>
          </button>
          <button
            onClick={() => {
              goTo('/dashboard/files')
              window.dispatchEvent(new CustomEvent('trigger-upload'))
            }}
            className="flex flex-col items-center gap-2 p-4 rounded-xl border border-dark-400 hover:bg-dark-500 transition-colors"
          >
            <div className="w-10 h-10 bg-dark-500 border-dark-400 rounded-lg flex items-center justify-center">
              <Download size={20} className="text-green-400" />
            </div>
            <span className="text-sm font-medium text-foreground">Upload</span>
          </button>
          <button
            onClick={() => goTo('/dashboard/settings')}
            className="flex flex-col items-center gap-2 p-4 rounded-xl border border-dark-400 hover:bg-dark-500 transition-colors"
          >
            <div className="w-10 h-10 bg-dark-500 border-dark-400 rounded-lg flex items-center justify-center">
              <FolderOpen size={20} className="text-gray-400" />
            </div>
            <span className="text-sm font-medium text-foreground">Settings</span>
          </button>
        </div>
      </div>

      {/* Downloads Breakdown Modal */}
      {showDownloadsModal && (
        <div className="fixed inset-0 !mt-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in" onClick={() => setShowDownloadsModal(false)}>
          <div className="bg-dark-600 border border-dark-400 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[85vh]" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-dark-400 bg-dark-700/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                  <Download size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-foreground">Download Statistics</h3>
                  <p className="text-xs text-muted-foreground">
                    Total Downloads: <span className="font-semibold text-primary">{stats.totalDownloads}</span>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowDownloadsModal(false)}
                className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-dark-500 rounded-lg transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Direct Link Notice Banner */}
            <div className="px-6 pt-4 pb-1">
              <div className="bg-indigo-500/10 border border-indigo-500/25 rounded-xl p-3 flex items-start gap-2.5">
                <AlertTriangle size={15} className="text-indigo-600 dark:text-indigo-400 mt-0.5 flex-shrink-0" />
                <p className="text-xs text-indigo-950 dark:text-indigo-200 leading-relaxed">
                  <strong>Note:</strong> Direct link downloads are not counted here. Only downloads from shared link pages are tracked.
                </p>
              </div>
            </div>

            {/* Content List */}
            <div className="p-6 overflow-y-auto space-y-3 flex-1">
              {downloadFilesList.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Download size={36} className="mx-auto mb-2 opacity-60" />
                  <p className="text-sm font-medium">No generated share links yet.</p>
                  <p className="text-xs opacity-75 mt-1">Generate a share link on any file to track its download counts.</p>
                </div>
              ) : (
                downloadFilesList.map((file) => (
                  <div key={file.id} className="flex items-center justify-between p-3.5 bg-dark-500/60 border border-dark-400/60 rounded-xl hover:border-dark-300 transition-all">
                    <div className="min-w-0 flex-1 pr-3">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${
                          file.sharing_status === 'public'
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                            : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20'
                        }`}>
                          {file.sharing_status}
                        </span>
                        <p className="text-sm font-medium text-foreground truncate">{file.file_name}</p>
                      </div>
                      <p className="text-xs text-muted-foreground truncate">
                        Link: {window.location.origin}/s/{file.unique_share_hash}
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5 flex-shrink-0">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-xs font-bold">
                        <Download size={13} />
                        {file.download_count || 0}
                      </span>
                      <button
                        onClick={() => copyShareLink(file.unique_share_hash, file.id)}
                        className="p-2 bg-dark-400 hover:bg-dark-300 text-foreground/90 rounded-lg transition-colors"
                        title="Copy Share Link"
                      >
                        {copiedId === file.id ? <Check size={15} className="text-emerald-400" /> : <Copy size={15} />}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {/* First-Login Backblaze B2 Setup Popup */}
      <Dialog open={showB2SetupModal} onOpenChange={(open) => { if (!open) dismissB2Modal() }}>
        <DialogContent className="max-w-md">
          <DialogHeader className="items-center text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mx-auto">
              <HardDrive size={24} />
            </div>
            <DialogTitle className="text-center">Connect Backblaze B2 Bucket</DialogTitle>
            <DialogDescription className="text-center leading-relaxed">
              Please connect your Backblaze B2 bucket before using Neo Files Transfer features (10 GB free, no card required).
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row gap-3 sm:justify-stretch pt-2">
            <Button type="button" variant="secondary" onClick={dismissB2Modal} className="flex-1">
              Close
            </Button>
            <Button type="button" onClick={goToB2Settings} className="flex-1">
              Go to B2 Settings
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function StatCard({ icon: Icon, label, value, color, loading, onClick, hint }) {
  const colors = {
    blue: 'bg-blue-600/20 text-blue-400',
    purple: 'bg-purple-600/20 text-purple-400',
    green: 'bg-green-600/20 text-green-400',
    orange: 'bg-amber-500/20 text-amber-400',
  }
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && onClick) {
          e.preventDefault()
          onClick()
        }
      }}
      className="card flex items-center gap-4 cursor-pointer hover:border-primary-500/40 hover:bg-dark-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-all group relative"
      title={hint}
    >
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${colors[color]}`}>
        <Icon size={20} />
      </div>
      <div className="flex-1">
        <p className="text-2xl font-bold text-foreground leading-none">
          {loading ? '—' : value}
        </p>
        <p className="text-xs text-gray-400 mt-1">{label}</p>
      </div>
    </div>
  )
}
