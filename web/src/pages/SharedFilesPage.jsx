import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../services/supabase'
import toast from 'react-hot-toast'
import { Copy, Globe, Lock, Link2 } from 'lucide-react'
import { generateShareUrl, generateDirectDownloadUrl, formatDate } from '../utils/helpers'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'

export default function SharedFilesPage() {
  const { user } = useAuth()
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [processingText, setProcessingText] = useState(null)
  const [shareModal, setShareModal] = useState(null)

  useBodyScrollLock(Boolean(shareModal || processingText))

  useEffect(() => {
    loadSharedFiles()
  }, [])

  async function loadSharedFiles() {
    try {
      const { data } = await supabase
        .from('shared_files')
        .select('*')
        .eq('user_id', user.id)
        .not('unique_share_hash', 'is', null)
        .order('created_at', { ascending: false })

      setFiles(data || [])
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  async function toggleStatus(file) {
    const newStatus = file.sharing_status === 'public' ? 'private' : 'public'
    setProcessingText(newStatus === 'public' ? 'Making file public...' : 'Making file private...')
    try {
      await supabase
        .from('shared_files')
        .update({ sharing_status: newStatus })
        .eq('id', file.id)

      toast.success(`Link is now ${newStatus}`)
      loadSharedFiles()
    } catch (err) {
      toast.error('Failed to update')
    } finally {
      setProcessingText(null)
    }
  }

  function copyLink(hash) {
    navigator.clipboard.writeText(generateShareUrl(hash))
    toast.success('Link copied to clipboard!')
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-foreground font-['Space_Grotesk']">Shared Files</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Manage your file share links. Toggle between public and private access.
        </p>
      </div>

      {files.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl text-center py-12 px-6">
          <Link2 size={44} className="mx-auto text-muted-foreground mb-3 opacity-60" />
          <p className="text-muted-foreground text-sm">No shared files yet. Upload a file to generate a share link.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {files.map(file => (
            <div key={file.id} className="bg-card border border-border rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4 hover:border-primary/30 transition-all">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <h3 className="text-sm font-semibold text-foreground truncate">{file.file_name}</h3>
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                    file.sharing_status === 'public'
                      ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                      : 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                  }`}>
                    {file.sharing_status === 'public' ? <Globe size={12} className="text-emerald-500 animate-pulse" /> : <Lock size={12} className="text-amber-500" />}
                    {file.sharing_status}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <code className="text-xs text-muted-foreground bg-muted/70 border border-border px-2.5 py-1 rounded-lg truncate max-w-xs sm:max-w-md">
                    {generateShareUrl(file.unique_share_hash)}
                  </code>
                  <button
                    onClick={() => copyLink(file.unique_share_hash)}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    title="Copy link"
                  >
                    <Copy size={14} />
                  </button>
                </div>
                <p className="text-xs text-muted-foreground mt-1.5">
                  Created {formatDate(file.created_at)} · v{file.current_version_num}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-border/60">
                <button
                  onClick={() => setShareModal(file)}
                  className="btn-secondary text-sm flex items-center gap-1.5 flex-1 sm:flex-initial justify-center"
                >
                  <Copy size={14} /> Share
                </button>
                <button
                  onClick={() => toggleStatus(file)}
                  className={`text-sm flex items-center gap-1.5 py-2 px-4 rounded-xl font-medium transition-colors border flex-1 sm:flex-initial justify-center ${
                    file.sharing_status === 'public'
                      ? 'bg-muted/60 text-foreground border-border hover:bg-muted'
                      : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20 hover:bg-emerald-500/20'
                  }`}
                >
                  {file.sharing_status === 'public' ? (
                    <><Lock size={14} /> Make Private</>
                  ) : (
                    <><Globe size={14} /> Make Public</>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Share Links Modal */}
      {shareModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setShareModal(null)}>
          <div className="bg-card border border-border rounded-2xl shadow-2xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="space-y-5 font-sans text-left">
              <div>
                <h3 className="font-semibold text-foreground text-lg font-['Space_Grotesk'] mb-1">Share File</h3>
                <p className="text-xs text-gray-400 truncate">{shareModal.file_name}</p>
              </div>

              {/* Option A: Web Share Link */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-indigo-400 uppercase tracking-wider">
                  Option A: Web Download Page Link
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    className="input-field text-xs bg-dark-500 py-2 border-dark-400 select-all"
                    value={generateShareUrl(shareModal.unique_share_hash)}
                  />
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(generateShareUrl(shareModal.unique_share_hash))
                      toast.success('Web download link copied!')
                    }}
                    className="btn-primary py-2 px-4 text-xs font-semibold shrink-0"
                  >
                    Copy
                  </button>
                </div>
                <p className="text-[11px] text-gray-400 leading-normal">
                  Opens the beautiful download page with real-time progress bar. Perfect for sharing with users.
                </p>
              </div>

              {/* Option B: Direct API Download Link */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-pink-400 uppercase tracking-wider">
                  Option B: Direct Download Link
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    className="input-field text-xs bg-dark-500 py-2 border-dark-400 select-all"
                    value={generateDirectDownloadUrl(shareModal.unique_share_hash, shareModal.is_folder, shareModal.file_size)}
                  />
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(generateDirectDownloadUrl(shareModal.unique_share_hash, shareModal.is_folder, shareModal.file_size))
                      toast.success('Direct download link copied!')
                    }}
                    className="btn-primary py-2 px-4 text-xs font-semibold shrink-0"
                  >
                    Copy
                  </button>
                </div>
                <p className="text-[11px] text-gray-400 leading-normal">
                  Direct stream connection. Clicking this link in any browser or website starts downloading the file instantly in the background without redirecting.
                </p>
              </div>

              <div className="flex justify-end pt-2">
                <button className="btn-secondary text-xs py-2 px-4" onClick={() => setShareModal(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Global Processing Loader Spinner */}
      {processingText && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-[9999] flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-dark-600 border border-dark-400/80 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl animate-scale-in text-center relative overflow-hidden">
            <div className="w-16 h-16 mx-auto flex items-center justify-center pt-1">
              <div className="w-12 h-12 border-4 border-primary-500 border-t-transparent rounded-full animate-spin" />
            </div>
            <div className="space-y-1.5 px-2">
              <p className="text-foreground text-sm font-semibold tracking-wide break-words break-all leading-relaxed">
                {processingText}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
