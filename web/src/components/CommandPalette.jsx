import { useEffect, useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { useAuth } from '../contexts/AuthContext'
import {
  Search, File, Folder, Star, LayoutDashboard, FolderOpen,
  Share2, Settings, HardDrive, X, CornerDownLeft, Bell, Trash2
} from 'lucide-react'
import { formatFileSize } from '../utils/helpers'

export default function CommandPalette({ open, onClose, onNavigate }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(false)
  const inputRef = useRef(null)

  useEffect(() => {
    if (!open) {
      setQuery('')
      return
    }
    setTimeout(() => inputRef.current?.focus(), 30)
    if (user?.id) {
      loadRecentFiles()
    }
  }, [open, user?.id])

  async function loadRecentFiles() {
    setLoading(true)
    try {
      const { data } = await supabase
        .from('shared_files')
        .select('id, file_name, is_folder, file_size, is_starred, file_tag, unique_share_hash')
        .eq('user_id', user.id)
        .is('deleted_at', null)
        .order('is_starred', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200)
      setFiles(data || [])
    } catch {
      setFiles([])
    } finally {
      setLoading(false)
    }
  }

  if (!open) return null

  const quickActions = [
    { label: 'Overview Dashboard', tab: 'dashboard', icon: LayoutDashboard },
    { label: 'My Files', tab: 'files', icon: FolderOpen },
    { label: 'Shared Links', tab: 'shared', icon: Share2 },
    { label: 'Recycle Bin', tab: 'trash', icon: Trash2 },
    { label: 'Notifications', tab: 'notifications', icon: Bell },
    { label: 'Cloud Storage Settings (B2 / R2)', tab: 'settings', customUrl: '/dashboard/settings?tab=b2', icon: HardDrive },
    { label: 'Account Settings', tab: 'settings', icon: Settings },
  ].filter(a => a.label.toLowerCase().includes(query.toLowerCase()))

  const allMatchedFiles = files.filter(f =>
    f.file_name?.toLowerCase().includes(query.toLowerCase()) ||
    (f.file_tag && f.file_tag.toLowerCase().includes(query.toLowerCase()))
  )
  const matchedFiles = query.trim() ? allMatchedFiles : allMatchedFiles.slice(0, 20)

  function go(tab, fileId = null, customUrl = null) {
    onClose()
    if (onNavigate) {
      onNavigate(tab, fileId, customUrl)
    } else {
      navigate(customUrl || (tab === 'dashboard' ? '/dashboard' : `/dashboard/${tab}`))
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
          <Search size={18} className="text-muted-foreground flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') onClose()
              if (e.key === 'Enter') {
                if (matchedFiles.length > 0) {
                  const first = matchedFiles[0]
                  go(first.is_folder ? 'files' : 'versions', first.is_folder ? null : first.id)
                } else if (quickActions.length > 0) {
                  go(quickActions[0].tab, null, quickActions[0].customUrl || null)
                }
              }
            }}
            placeholder="Search files, tags, or jump to a page..."
            className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-3">
          {quickActions.length > 0 && (
            <div>
              <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Quick Navigation
              </p>
              <div className="space-y-0.5">
                {quickActions.map(action => {
                  const Icon = action.icon
                  return (
                    <button
                      key={action.label}
                      onClick={() => go(action.tab, null, action.customUrl || null)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm text-foreground hover:bg-muted transition-colors text-left"
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon size={15} className="text-primary" />
                        {action.label}
                      </span>
                      <CornerDownLeft size={13} className="text-muted-foreground" />
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div>
            <div className="px-3 py-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <span>
                File Versions {loading ? '(Loading...)' : `(${matchedFiles.length}${allMatchedFiles.length > matchedFiles.length ? ` of ${allMatchedFiles.length}` : ''})`}
              </span>
              <span className="text-[10px] font-medium normal-case tracking-normal text-muted-foreground/80">
                Click to manage versions
              </span>
            </div>
            {matchedFiles.length === 0 && !loading ? (
              <p className="px-3 py-4 text-xs text-muted-foreground text-center">No matching files found</p>
            ) : (
              <div className="space-y-0.5">
                {matchedFiles.map(file => (
                  <button
                    key={file.id}
                    onClick={() => go(file.is_folder ? 'files' : 'versions', file.is_folder ? null : file.id)}
                    className="group w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-sm text-foreground hover:bg-muted transition-colors text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      {file.is_folder
                        ? <Folder size={15} className="text-indigo-400 flex-shrink-0" />
                        : <File size={15} className="text-muted-foreground flex-shrink-0" />}
                      <span className="truncate">{file.file_name}</span>
                      {file.is_starred && <Star size={12} className="text-amber-400 fill-amber-400 flex-shrink-0" />}
                      {file.file_tag && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted text-muted-foreground border border-border flex-shrink-0">
                          {file.file_tag}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground flex-shrink-0">
                      <span className="hidden group-hover:inline text-[11px] text-primary font-medium">
                        {file.is_folder ? 'Open Folder →' : 'Versions →'}
                      </span>
                      <span>{file.is_folder ? 'Folder' : formatFileSize(file.file_size || 0)}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-2 border-t border-border bg-muted/30 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>Press <kbd className="px-1.5 py-0.5 rounded bg-card border border-border font-mono">Esc</kbd> to close</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-card border border-border font-mono">Ctrl</kbd> + <kbd className="px-1.5 py-0.5 rounded bg-card border border-border font-mono">K</kbd> anytime</span>
        </div>
      </div>
    </div>
  )
}
