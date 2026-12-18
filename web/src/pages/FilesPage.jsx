import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../services/supabase'
import toast from 'react-hot-toast'
import JSZip from 'jszip'
import {
  Search, Upload, MoreVertical, Download, Pencil, Trash2,
  Share2, History, FileText, Image, Video, Archive, Table,
  Presentation, File, SortAsc, Plus, Folder, ChevronRight,
  CheckSquare, Square, FolderInput, X, Code2, BarChart2, Eye,
  RotateCcw, Trash, ShieldCheck, LayoutGrid, List, Star, Tag, Info,
} from 'lucide-react'
import { formatFileSize, formatUploadSpeed, formatDate, getExtension, generateShareUrl, generateDirectDownloadUrl, generateMediaPreviewUrl, formatErrorMessage } from '../utils/helpers'
import { useNavigate } from 'react-router-dom'
import VersionApiModal from '../components/VersionApiModal'
import ShareModal from '../components/ShareModal'
import FileAnalyticsModal from '../components/FileAnalyticsModal'
import MediaPreviewModal from '../components/MediaPreviewModal'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'

const FILE_TAGS = {
  Beta: 'bg-amber-500/10 text-amber-500 border-amber-500/25',
  Release: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25',
  Backup: 'bg-sky-500/10 text-sky-500 border-sky-500/25',
  Important: 'bg-rose-500/10 text-rose-500 border-rose-500/25',
}

const ALLOWED_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml',
  'video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska',
  'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/m4a', 'audio/aac', 'audio/flac', 'audio/x-m4a',
  'application/zip', 'application/x-zip-compressed', 'application/x-rar-compressed', 'application/x-7z-compressed',
  'application/vnd.android.package-archive',
  'text/plain', 'application/json', 'text/markdown'
]

const DEFAULT_BLOCKED_EXTENSIONS = ['exe', 'bat', 'cmd', 'msi', 'scr']

function getUniqueFileName(originalName, existingFiles) {
  if (!existingFiles || !Array.isArray(existingFiles)) return originalName
  const existingNames = existingFiles
    .map(f => f && f.file_name ? f.file_name.toLowerCase() : '')
    .filter(name => name !== '')

  let name = originalName

  if (!existingNames.includes(name.toLowerCase())) {
    return name
  }

  const lastDotIndex = originalName.lastIndexOf('.')
  let baseName = originalName
  let ext = ''

  if (lastDotIndex !== -1) {
    baseName = originalName.substring(0, lastDotIndex)
    ext = originalName.substring(lastDotIndex)
  }

  let counter = 1
  while (existingNames.includes(`${baseName} (${counter})${ext}`.toLowerCase())) {
    counter++
  }

  return `${baseName} (${counter})${ext}`
}

const ICON_MAP = {
  'file-text': FileText,
  'image': Image,
  'video': Video,
  'archive': Archive,
  'table': Table,
  'presentation': Presentation,
  'file': File,
}

export default function FilesPage({ onViewVersions, initialViewMode = 'files' }) {
  const { user, profile, sharingEnabled } = useAuth()
  const navigate = useNavigate()
  const fileInputRef = useRef(null)
  const folderInputRef = useRef(null)
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [processingText, setProcessingText] = useState(null)
  const [uploadProgress, setUploadProgress] = useState(null)
  const [uploadSpeed, setUploadSpeed] = useState('')
  const [uploadInfo, setUploadInfo] = useState(null)
  const speedTrackerRef = useRef({ lastTime: 0, lastLoaded: 0 })
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('file_name')
  const [sortDir, setSortDir] = useState('asc')
  const [activeMenu, setActiveMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState({ openUp: false })
  const [renameModal, setRenameModal] = useState(null)
  const [shareModal, setShareModal] = useState(null)
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [newName, setNewName] = useState('')
  const [versionApiModalFile, setVersionApiModalFile] = useState(null)
  const [previewModalFile, setPreviewModalFile] = useState(null)
  const [analyticsModalFile, setAnalyticsModalFile] = useState(null)
  const [viewMode, setViewMode] = useState(initialViewMode) // 'files' | 'trash'

  useEffect(() => {
    setViewMode(initialViewMode)
    setCurrentFolder(null)
    setFolderPath([])
    setSelectedIds(new Set())
    setSearch('')
  }, [initialViewMode])
  const menuRef = useRef(null)

  // Folders and batching states
  const [currentFolder, setCurrentFolder] = useState(() => {
    try {
      const savedPath = localStorage.getItem('activeFolderPath')
      if (savedPath) {
        const parsed = JSON.parse(savedPath)
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed[parsed.length - 1]
        }
      }
    } catch (e) { }
    return null
  })

  const [folderPath, setFolderPath] = useState(() => {
    try {
      const savedPath = localStorage.getItem('activeFolderPath')
      if (savedPath) {
        const parsed = JSON.parse(savedPath)
        if (Array.isArray(parsed)) return parsed
      }
    } catch (e) { }
    return []
  })

  const [uploadQueue, setUploadQueue] = useState([])
  const [fileLayout, setFileLayout] = useState(() => localStorage.getItem('filesLayout') || 'list')
  const [tagFilter, setTagFilter] = useState('all')
  const [duplicatePrompt, setDuplicatePrompt] = useState(null)
  const [tagModalFile, setTagModalFile] = useState(null)
  const [infoModalFile, setInfoModalFile] = useState(null)
  const [actionSheetFile, setActionSheetFile] = useState(null)
  const [blockedExtensions, setBlockedExtensions] = useState(DEFAULT_BLOCKED_EXTENSIONS)

  useEffect(() => {
    supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'blocked_extensions')
      .maybeSingle()
      .then(({ data }) => {
        if (Array.isArray(data?.value)) {
          setBlockedExtensions(data.value)
        }
      })
      .catch(() => {})
  }, [])
  const [folderCreateModal, setFolderCreateModal] = useState(false)
  const [folderName, setFolderName] = useState('')

  // Multi-select states
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false)
  const [moveModal, setMoveModal] = useState(false)
  const [allFolders, setAllFolders] = useState([])
  const lastSelectedIdx = useRef(null)
  const activeXhrRef = useRef(null)
  const isCancelledRef = useRef(false)
  const searchInputRef = useRef(null)
  const [isDragging, setIsDragging] = useState(false)
  const dragCounterRef = useRef(0)
  const menuLeaveTimerRef = useRef(null)

  // Prevent background scrolling when any modal / confirmation popup is active
  const isAnyModalActive = Boolean(
    renameModal || shareModal || deleteConfirm || versionApiModalFile ||
    previewModalFile || analyticsModalFile || folderCreateModal || bulkDeleteConfirm || moveModal ||
    infoModalFile || actionSheetFile || tagModalFile
  )
  useBodyScrollLock(isAnyModalActive)

  // Keyboard navigation & shortcuts (Esc, Delete, / or Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select'

      if (e.key === 'Escape') {
        if (renameModal) { setRenameModal(null); return }
        if (folderCreateModal) { setFolderCreateModal(false); setFolderName(''); return }
        if (deleteConfirm) { setDeleteConfirm(null); return }
        if (bulkDeleteConfirm) { setBulkDeleteConfirm(false); return }
        if (moveModal) { setMoveModal(false); return }
        if (infoModalFile) { setInfoModalFile(null); return }
        if (actionSheetFile) { setActionSheetFile(null); return }
        if (tagModalFile) { setTagModalFile(null); return }
        if (previewModalFile) { setPreviewModalFile(null); return }
        if (analyticsModalFile) { setAnalyticsModalFile(null); return }
        if (versionApiModalFile) { setVersionApiModalFile(null); return }
        if (shareModal) { setShareModal(null); return }
        if (activeMenu) { setActiveMenu(null); return }
        if (selectedIds.size > 0) { setSelectedIds(new Set()); return }
        if (isTyping) { document.activeElement.blur(); return }
      }

      if (isTyping || isAnyModalActive) return

      if ((e.key === '/' || e.code === 'Slash') && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.scrollIntoView({ block: 'nearest' })
        return
      }

      if (e.key === 'Delete' && selectedIds.size > 0) {
        e.preventDefault()
        setBulkDeleteConfirm(true)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    renameModal, folderCreateModal, deleteConfirm, bulkDeleteConfirm, moveModal,
    previewModalFile, analyticsModalFile, versionApiModalFile, shareModal, activeMenu,
    selectedIds, isAnyModalActive
  ])

  function handleCancelUpload() {
    isCancelledRef.current = true
    if (activeXhrRef.current) {
      activeXhrRef.current.abort()
      activeXhrRef.current = null
    }
    setUploading(false)
    setProcessingText(null)
    setUploadProgress(null)
    setUploadSpeed('')
    setUploadInfo(null)
    setUploadQueue([])
  }

  function handleOpenFolder(folder) {
    const newPath = [...folderPath, folder]
    setCurrentFolder(folder)
    setFolderPath(newPath)
    setSelectedIds(new Set())
    try {
      localStorage.setItem('activeFolderId', folder.id)
      localStorage.setItem('activeFolderPath', JSON.stringify(newPath))
    } catch (e) { }
  }

  function handleNavigateRoot() {
    setCurrentFolder(null)
    setFolderPath([])
    setSelectedIds(new Set())
    try {
      localStorage.removeItem('activeFolderId')
      localStorage.removeItem('activeFolderPath')
    } catch (e) { }
  }

  function handleNavigateBreadcrumb(folder, index) {
    const newPath = folderPath.slice(0, index + 1)
    setCurrentFolder(folder)
    setFolderPath(newPath)
    setSelectedIds(new Set())
    try {
      localStorage.setItem('activeFolderId', folder.id)
      localStorage.setItem('activeFolderPath', JSON.stringify(newPath))
    } catch (e) { }
  }

  async function loadAllFolders() {
    const { data } = await supabase
      .from('shared_files')
      .select('id, file_name, parent_folder_id')
      .eq('user_id', user.id)
      .eq('is_folder', true)
    setAllFolders(data || [])
  }

  function toggleSelect(fileId, idx, e) {
    if (e.shiftKey && lastSelectedIdx.current !== null) {
      // Shift-click: select range
      const idxA = Math.min(lastSelectedIdx.current, idx)
      const idxB = Math.max(lastSelectedIdx.current, idx)
      setSelectedIds(prev => {
        const next = new Set(prev)
        filteredFiles.slice(idxA, idxB + 1).forEach(f => next.add(f.id))
        return next
      })
    } else {
      setSelectedIds(prev => {
        const next = new Set(prev)
        if (next.has(fileId)) next.delete(fileId)
        else next.add(fileId)
        return next
      })
    }
    lastSelectedIdx.current = idx
  }

  function toggleSelectAll() {
    if (selectedIds.size === filteredFiles.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(filteredFiles.map(f => f.id)))
    }
  }

  async function handleBatchZipDownload() {
    const selectedFiles = files.filter(f => selectedIds.has(f.id) && !f.is_folder)
    if (selectedFiles.length === 0) {
      toast.error('Please select valid files to package into a ZIP archive')
      return
    }

    setProcessingText(`Packaging ${selectedFiles.length} file(s) into .ZIP...`)
    try {
      const zip = new JSZip()
      for (let i = 0; i < selectedFiles.length; i++) {
        const sf = selectedFiles[i]
        setProcessingText(`Fetching file ${i + 1}/${selectedFiles.length}: ${sf.file_name}...`)
        const fetchUrl = generateMediaPreviewUrl(sf)
        const res = await fetch(fetchUrl)
        if (!res.ok) throw new Error(`Could not fetch ${sf.file_name} (HTTP ${res.status})`)
        const blob = await res.blob()
        zip.file(sf.file_name, blob)
      }

      setProcessingText('Building final ZIP compression...')
      const zipBlob = await zip.generateAsync({ type: 'blob' })
      const url = window.URL.createObjectURL(zipBlob)
      const a = document.createElement('a')
      a.href = url
      a.download = `neo_batch_${Date.now()}.zip`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(url)
      toast.success('Batch ZIP download started!')
    } catch (err) {
      toast.error('ZIP packaging failed: ' + err.message)
    } finally {
      setProcessingText(null)
    }
  }

  async function handleRestore(fileToRestore) {
    setProcessingText('Restoring item...')
    try {
      const { error } = await supabase
        .from('shared_files')
        .update({ deleted_at: null })
        .eq('id', fileToRestore.id)

      if (error) throw error

      await supabase.from('activity_logs').insert({
        user_id: user.id,
        action: 'restore_file',
        details: `Restored: ${fileToRestore.file_name}`,
      })

      toast.success('Restored to My Files')
      loadFiles()
    } catch (err) {
      toast.error(formatErrorMessage(err))
    } finally {
      setProcessingText(null)
    }
  }

  async function handleBulkRestore() {
    setProcessingText(`Restoring ${selectedIds.size} item(s)...`)
    try {
      const { error } = await supabase
        .from('shared_files')
        .update({ deleted_at: null })
        .in('id', Array.from(selectedIds))

      if (error) throw error

      await supabase.from('activity_logs').insert({
        user_id: user.id,
        action: 'bulk_restore',
        details: `Restored ${selectedIds.size} item(s)`,
      })

      toast.success(`${selectedIds.size} item(s) restored!`)
      setSelectedIds(new Set())
      loadFiles()
    } catch (err) {
      toast.error(formatErrorMessage(err))
    } finally {
      setProcessingText(null)
    }
  }

  async function handleBulkDelete() {
    setProcessingText(viewMode === 'files' ? `Moving ${selectedIds.size} item(s) to Recycle Bin...` : `Permanently deleting ${selectedIds.size} item(s)...`)
    setBulkDeleteConfirm(false)
    try {
      if (viewMode === 'files') {
        const { error } = await supabase
          .from('shared_files')
          .update({ deleted_at: new Date().toISOString() })
          .in('id', Array.from(selectedIds))

        if (error) throw error

        await supabase.from('activity_logs').insert({
          user_id: user.id,
          action: 'bulk_trash',
          details: `Moved ${selectedIds.size} item(s) to Recycle Bin`,
        })

        toast.success(`${selectedIds.size} item(s) moved to Recycle Bin`)
      } else {
        const { data: { session } } = await supabase.auth.getSession()
        const token = session?.access_token
        const proxyUrl = (import.meta.env.VITE_PROXY_URL || 'https://api.neofilestransfer.site').replace(/\/$/, '')
        const itemsToDelete = files.filter(f => selectedIds.has(f.id))

        for (const item of itemsToDelete) {
          if (item.storage_provider === 'b2' && item.storage_node_id && item.b2_object_key) {
            try {
              await fetch(`${proxyUrl}/b2/object`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  node_id: item.storage_node_id,
                  object_key: item.b2_object_key,
                  file_size: item.file_size || 0,
                }),
              })
            } catch (e) {
              console.warn(`B2 delete error for ${item.file_name}:`, e)
            }
          }
          await supabase.from('file_versions').delete().eq('file_id', item.id)
          await supabase.from('custom_share_links').delete().eq('file_id', item.id)
          await supabase.from('file_download_logs').delete().eq('file_id', item.id)
          await supabase.from('shared_files').delete().eq('id', item.id)
        }

        await supabase.from('activity_logs').insert({
          user_id: user.id,
          action: 'bulk_permanent_delete',
          details: `Permanently deleted ${itemsToDelete.length} item(s)`,
        })

        toast.success(`${itemsToDelete.length} item(s) permanently deleted`)
      }

      setSelectedIds(new Set())
      loadFiles()
    } catch (err) {
      toast.error(formatErrorMessage(err))
    } finally {
      setProcessingText(null)
    }
  }

  async function handleBulkMove(targetFolderId) {
    setProcessingText(`Moving ${selectedIds.size} item(s)...`)
    setMoveModal(false)
    try {
      const { error } = await supabase
        .from('shared_files')
        .update({ parent_folder_id: targetFolderId })
        .in('id', Array.from(selectedIds))

      if (error) throw error

      await supabase.from('activity_logs').insert({
        user_id: user.id,
        action: 'bulk_move',
        details: `Moved ${selectedIds.size} item(s)`,
      })

      toast.success(`${selectedIds.size} item(s) moved successfully`)
      setSelectedIds(new Set())
      loadFiles()
    } catch (err) {
      toast.error(formatErrorMessage(err))
    } finally {
      setProcessingText(null)
    }
  }

  useEffect(() => {
    loadFiles()
  }, [currentFolder, sortBy, sortDir, viewMode])

  useEffect(() => {
    window.addEventListener('trigger-upload', () => fileInputRef.current?.click())
    return () => window.removeEventListener('trigger-upload', () => { })
  }, [])

  useEffect(() => {
    function handleClick(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setActiveMenu(null)
      }
    }
    document.addEventListener('click', handleClick)
    return () => document.removeEventListener('click', handleClick)
  }, [])

  async function loadFiles() {
    setLoading(true)
    try {
      if (currentFolder?.id && viewMode !== 'trash') {
        const { data: folderRecord } = await supabase
          .from('shared_files')
          .select('id, file_name')
          .eq('id', currentFolder.id)
          .eq('user_id', user.id)
          .is('deleted_at', null)
          .maybeSingle()

        if (!folderRecord) {
          setCurrentFolder(null)
          setFolderPath([])
          try {
            localStorage.removeItem('activeFolderId')
            localStorage.removeItem('activeFolderPath')
          } catch (e) { }
          return
        }
      }

      let query = supabase
        .from('shared_files')
        .select('*, file_versions(*)')
        .eq('user_id', user.id)

      if (viewMode === 'trash') {
        query = query.not('deleted_at', 'is', null)
      } else {
        query = query.is('deleted_at', null)
        if (currentFolder) {
          query = query.eq('parent_folder_id', currentFolder.id)
        } else {
          query = query.is('parent_folder_id', null)
        }
      }

      const { data, error } = await query.order(sortBy, { ascending: sortDir === 'asc' })

      if (error) throw error
      setFiles(data || [])
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  async function uploadBatch(batch) {
    isCancelledRef.current = false
    setUploading(true)
    const { data: { session } } = await supabase.auth.getSession()
    const token = session?.access_token
    const googleToken = localStorage.getItem('google_provider_token') || session?.provider_token || ''

    const { data: userB2Nodes } = await supabase
      .from('storage_nodes')
      .select('id')
      .eq('owner_user_id', user.id)
      .eq('is_active', true)
      .limit(1)
    const useB2Storage = Boolean(userB2Nodes && userB2Nodes.length > 0)

    for (let i = 0; i < batch.length; i++) {
      if (isCancelledRef.current) break
      const item = batch[i]
      const file = item.fileObj ? item.fileObj : item
      const dbParentId = item.dbParentId !== undefined ? item.dbParentId : (currentFolder ? currentFolder.id : null)
      const driveParentId = item.driveParentId !== undefined ? item.driveParentId : (currentFolder ? currentFolder.google_drive_file_id : profile.drive_folder_id)

      setUploadInfo({ current: i + 1, total: batch.length, fileName: file.name })
      setUploadProgress(0)
      setUploadSpeed('')
      speedTrackerRef.current = { lastTime: performance.now(), lastLoaded: 0 }
      setProcessingText(`Uploading file ${i + 1} of ${batch.length}`)

      try {
        const uniqueName = getUniqueFileName(file.name, files)
        const proxyUrl = import.meta.env.VITE_PROXY_URL || 'https://api.neofilestransfer.site'
        const cleanProxy = proxyUrl.endsWith('/') ? proxyUrl.slice(0, -1) : proxyUrl
        let result

        if (useB2Storage) {
          // Direct Stream Upload to Backblaze B2 via Proxy
          result = await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest()
            activeXhrRef.current = xhr
            xhr.open('POST', `${cleanProxy}/upload-file`)
            xhr.setRequestHeader('Authorization', `Bearer ${token}`)
            xhr.setRequestHeader('x-file-name', encodeURIComponent(uniqueName))
            xhr.setRequestHeader('x-file-size', String(file.size))
            xhr.setRequestHeader('x-file-type', file.type || 'application/octet-stream')
            xhr.setRequestHeader('x-folder-id', dbParentId || 'b2')
            xhr.setRequestHeader('x-storage-provider', 'b2')

            xhr.upload.addEventListener('progress', (e) => {
              if (e.lengthComputable) {
                const pct = Math.round((e.loaded / e.total) * 100)
                setUploadProgress(pct)
                const now = performance.now()
                const timeDiff = (now - speedTrackerRef.current.lastTime) / 1000
                if (timeDiff >= 0.25 || e.loaded === e.total) {
                  const bytesDiff = Math.max(0, e.loaded - speedTrackerRef.current.lastLoaded)
                  const bps = timeDiff > 0 ? bytesDiff / timeDiff : 0
                  setUploadSpeed(formatUploadSpeed(bps))
                  speedTrackerRef.current = { lastTime: now, lastLoaded: e.loaded }
                }
              }
            })

            xhr.onload = () => {
              activeXhrRef.current = null
              if (xhr.status >= 200 && xhr.status < 300) {
                try {
                  resolve(JSON.parse(xhr.responseText))
                } catch {
                  reject(new Error('Invalid response from Backblaze B2 upload proxy'))
                }
              } else {
                try {
                  const errJson = JSON.parse(xhr.responseText)
                  reject(new Error(errJson.error || `B2 upload failed with status ${xhr.status}`))
                } catch {
                  reject(new Error(`B2 upload failed with status ${xhr.status}`))
                }
              }
            }

            xhr.onerror = () => {
              activeXhrRef.current = null
              reject(new Error('B2 upload failed: Network connection dropped.'))
            }
            xhr.onabort = () => {
              activeXhrRef.current = null
              reject(new Error('Upload aborted.'))
            }

            xhr.send(file)
          })
        } else if (proxyUrl) {
          // Direct High-speed Upload to Google Drive using Client-side resumable stream
          let accessToken = localStorage.getItem('google_provider_token') || ''

          const refreshGoogleAccessToken = async () => {
            const cleanProxy = proxyUrl.endsWith('/') ? proxyUrl.slice(0, -1) : proxyUrl
            const { data: { session: currentSession } } = await supabase.auth.getSession()
            const freshToken = currentSession?.access_token || token
            const refreshRes = await fetch(`${cleanProxy}/refresh-token`, {
              headers: { 'Authorization': `Bearer ${freshToken}` }
            })
            if (!refreshRes.ok) {
              const errData = await refreshRes.json().catch(() => ({}))
              throw new Error(errData.error || 'Google Drive connection expired. Please reconnect in settings.')
            }
            const data = await refreshRes.json()
            localStorage.setItem('google_provider_token', data.google_access_token)
            return data.google_access_token
          }

          // Step 1: Initiate session on Google Drive
          let uploadUrl
          try {
            if (!accessToken) {
              accessToken = await refreshGoogleAccessToken()
            }

            const startSession = async (tokenVal) => {
              return await fetch(
                'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
                {
                  method: 'POST',
                  headers: {
                    'Authorization': `Bearer ${tokenVal}`,
                    'Content-Type': 'application/json; charset=UTF-8',
                    'X-Upload-Content-Type': file.type || 'application/octet-stream'
                  },
                  body: JSON.stringify({
                    name: uniqueName,
                    parents: [driveParentId]
                  })
                }
              )
            }

            let initiateResponse = await startSession(accessToken)
            if (initiateResponse.status === 401) {
              console.log('Access token expired. Refreshing...')
              accessToken = await refreshGoogleAccessToken()
              initiateResponse = await startSession(accessToken)
            }

            if (!initiateResponse.ok) {
              const errTxt = await initiateResponse.text()
              throw new Error(`Google Drive API initiation failed: ${errTxt}`)
            }

            uploadUrl = initiateResponse.headers.get('Location')
            if (!uploadUrl) throw new Error('Did not receive location upload header from Google.')

          } catch (initErr) {
            throw new Error(`Failed to initiate Google Drive upload: ${initErr.message}`)
          }

          // Step 2: Upload raw file stream via XHR to track progress
          result = await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest()
            activeXhrRef.current = xhr
            xhr.open('PUT', uploadUrl)

            xhr.upload.addEventListener('progress', (e) => {
              if (e.lengthComputable) {
                const pct = Math.round((e.loaded / e.total) * 100)
                setUploadProgress(pct)

                const now = performance.now()
                const timeDiff = (now - speedTrackerRef.current.lastTime) / 1000
                if (timeDiff >= 0.25 || e.loaded === e.total) {
                  const bytesDiff = Math.max(0, e.loaded - speedTrackerRef.current.lastLoaded)
                  const bps = timeDiff > 0 ? bytesDiff / timeDiff : 0
                  setUploadSpeed(formatUploadSpeed(bps))
                  speedTrackerRef.current = { lastTime: now, lastLoaded: e.loaded }
                }
              }
            })

            xhr.onload = () => {
              activeXhrRef.current = null
              if (xhr.status >= 200 && xhr.status < 300) {
                try {
                  const driveData = JSON.parse(xhr.responseText)
                  resolve({ file_id: driveData.id, mime_type: driveData.mimeType })
                } catch (parseErr) {
                  reject(new Error('Failed to parse Google Drive response.'))
                }
              } else {
                reject(new Error(`Google Drive upload failed with status ${xhr.status}`))
              }
            }

            xhr.onerror = () => {
              activeXhrRef.current = null
              reject(new Error('Upload failed: Connection dropped. If connected to College/Campus Wi-Fi, the firewall may be blocking Google Drive uploads. Try switching to Mobile Data or Hotspot.'))
            }
            xhr.onabort = () => {
              activeXhrRef.current = null
              reject(new Error('Upload aborted.'))
            }

            xhr.send(file)
          })

        } else {
          // Fallback to old Supabase Edge Function path (100MB limit)
          result = await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest()
            activeXhrRef.current = xhr
            const uploadUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/upload-file`

            xhr.open('POST', uploadUrl)
            xhr.setRequestHeader('Authorization', `Bearer ${token}`)

            // Track upload progress
            xhr.upload.addEventListener('progress', (e) => {
              if (e.lengthComputable) {
                const pct = Math.round((e.loaded / e.total) * 100)
                setUploadProgress(pct)

                const now = performance.now()
                const timeDiff = (now - speedTrackerRef.current.lastTime) / 1000
                if (timeDiff >= 0.25 || e.loaded === e.total) {
                  const bytesDiff = Math.max(0, e.loaded - speedTrackerRef.current.lastLoaded)
                  const bps = timeDiff > 0 ? bytesDiff / timeDiff : 0
                  setUploadSpeed(formatUploadSpeed(bps))
                  speedTrackerRef.current = { lastTime: now, lastLoaded: e.loaded }
                }
              }
            })

            xhr.onload = () => {
              activeXhrRef.current = null
              if (xhr.status >= 200 && xhr.status < 300) {
                try {
                  resolve(JSON.parse(xhr.responseText))
                } catch (parseErr) {
                  resolve({ success: true })
                }
              } else {
                try {
                  const errJson = JSON.parse(xhr.responseText)
                  reject(new Error(errJson.error || `Server returned HTTP ${xhr.status}`))
                } catch (parseErr) {
                  reject(new Error(`Server returned HTTP ${xhr.status}`))
                }
              }
            }

            xhr.onerror = () => {
              activeXhrRef.current = null
              reject(new Error('Network error. Connection failed.'))
            }
            xhr.onabort = () => {
              activeXhrRef.current = null
              reject(new Error('Upload aborted.'))
            }

            const formData = new FormData()
            formData.append('file', file, uniqueName)
            formData.append('folder_id', driveParentId)
            formData.append('provider_token', googleToken)
            xhr.send(formData)
          })
        }

        const isApk = file.name.toLowerCase().endsWith('.apk') || file.type === 'application/vnd.android.package-archive'
        const storageProvider = result.storage_provider || 'gdrive'
        const insertPayload = {
          user_id: user.id,
          storage_provider: storageProvider,
          storage_node_id: result.storage_node_id || null,
          b2_object_key: result.b2_object_key || null,
          file_name: uniqueName,
          file_size: file.size,
          mime_type: file.type,
          current_version_num: 1,
          sharing_status: 'private',
          parent_folder_id: dbParentId,
        }

        if (isApk) {
          insertPayload.apk_version = 'v1.0.1'
          insertPayload.version_api_key = `apk_${crypto.randomUUID().replace(/-/g, '').substring(0, 16)}`
        }

        const { data: newFile, error: insertError } = await supabase
          .from('shared_files')
          .insert(insertPayload)
          .select('id')
          .single()

        if (insertError) throw insertError

        if (newFile) {
          await supabase.from('file_versions').insert({
            file_id: newFile.id,
            storage_provider: storageProvider,
            storage_node_id: result.storage_node_id || null,
            b2_object_key: result.b2_object_key || null,
            version_number: 1,
          })
        }

        await supabase.from('activity_logs').insert({
          user_id: user.id,
          action: 'upload',
          details: `Uploaded file: ${uniqueName}`,
        })

        toast.success(`${uniqueName} uploaded successfully`)
      } catch (err) {
        console.error(err)
        if (isCancelledRef.current) {
          toast.error('Upload cancelled')
          break
        }
        toast.error(`Failed to upload ${file.name}: ${err.message}`)
      }
    }

    setUploading(false)
    setProcessingText(null)
    setUploadProgress(null)
    setUploadSpeed('')
    setUploadInfo(null)
    loadFiles()
  }

  // Paste to upload (Ctrl+V) for clipboard images/files
  useEffect(() => {
    function onPaste(e) {
      if (viewMode !== 'files' || uploading) return
      const activeTag = document.activeElement?.tagName
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return
      const pasted = e.clipboardData?.files
      if (!pasted || pasted.length === 0) return

      e.preventDefault()
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      const normalized = Array.from(pasted).map((f, i) => {
        if (f.name === 'image.png' || f.name === 'blob') {
          const ext = f.type?.split('/')[1] || 'png'
          return new File([f], `pasted-${stamp}${i > 0 ? `-${i}` : ''}.${ext}`, { type: f.type || 'image/png' })
        }
        return f
      })
      toast.success(`Pasted ${normalized.length} file${normalized.length > 1 ? 's' : ''} — starting upload`)
      processFiles(normalized)
    }

    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [viewMode, uploading, files, currentFolder])

  async function toggleStar(file) {
    const nextStar = !file.is_starred
    setFiles(prev => prev.map(f => (f.id === file.id ? { ...f, is_starred: nextStar } : f)))
    const { error } = await supabase
      .from('shared_files')
      .update({ is_starred: nextStar })
      .eq('id', file.id)
    if (error) {
      setFiles(prev => prev.map(f => (f.id === file.id ? { ...f, is_starred: !nextStar } : f)))
      toast.error('Failed to update star status (run migration 036 if missing)')
    } else {
      toast.success(nextStar ? 'Pinned to Starred Files' : 'Removed from Starred')
    }
  }

  async function updateFileTag(file, newTag) {
    const value = file.file_tag === newTag ? null : newTag
    setFiles(prev => prev.map(f => (f.id === file.id ? { ...f, file_tag: value } : f)))
    setTagModalFile(null)
    const { error } = await supabase
      .from('shared_files')
      .update({ file_tag: value })
      .eq('id', file.id)
    if (error) {
      toast.error('Failed to update label (run migration 036 if missing)')
      loadFiles()
    } else {
      toast.success(value ? `Tagged as ${value}` : 'Tag removed')
    }
  }

  async function uploadAsNewVersion(existingFile, selectedFile) {
    setUploading(true)
    setUploadProgress(0)
    setUploadSpeed('')
    setProcessingText(`Uploading v${(existingFile.current_version_num || 1) + 1} of ${existingFile.file_name}...`)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      const proxyUrl = (import.meta.env.VITE_PROXY_URL || 'https://api.neofilestransfer.site').replace(/\/$/, '')
      const speedTracker = { lastTime: performance.now(), lastLoaded: 0 }

      const result = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        activeXhrRef.current = xhr
        xhr.open('POST', `${proxyUrl}/upload-file`)
        xhr.setRequestHeader('Authorization', `Bearer ${token}`)
        xhr.setRequestHeader('x-file-name', encodeURIComponent(existingFile.file_name))
        xhr.setRequestHeader('x-file-size', String(selectedFile.size))
        xhr.setRequestHeader('x-file-type', selectedFile.type || 'application/octet-stream')
        xhr.setRequestHeader('x-folder-id', existingFile.parent_folder_id || 'b2')
        xhr.setRequestHeader('x-storage-provider', 'b2')
        if (existingFile.storage_node_id && existingFile.b2_object_key) {
          xhr.setRequestHeader('x-old-b2-node-id', existingFile.storage_node_id)
          xhr.setRequestHeader('x-old-b2-key', existingFile.b2_object_key)
          if (existingFile.file_size) xhr.setRequestHeader('x-old-file-size', String(existingFile.file_size))
        }

        xhr.upload.addEventListener('progress', (ev) => {
          if (ev.lengthComputable) {
            setUploadProgress(Math.round((ev.loaded / ev.total) * 100))
            const now = performance.now()
            const dt = (now - speedTracker.lastTime) / 1000
            if (dt >= 0.25 || ev.loaded === ev.total) {
              const db = Math.max(0, ev.loaded - speedTracker.lastLoaded)
              setUploadSpeed(formatUploadSpeed(dt > 0 ? db / dt : 0))
              speedTracker.lastTime = now
              speedTracker.lastLoaded = ev.loaded
            }
          }
        })

        xhr.onload = () => {
          activeXhrRef.current = null
          if (xhr.status >= 200 && xhr.status < 300) {
            try { resolve(JSON.parse(xhr.responseText)) }
            catch { reject(new Error('Invalid response from upload proxy')) }
          } else {
            try { reject(new Error(JSON.parse(xhr.responseText).error || `Upload failed (${xhr.status})`)) }
            catch { reject(new Error(`Upload failed (${xhr.status})`)) }
          }
        }
        xhr.onerror = () => { activeXhrRef.current = null; reject(new Error('Network error')) }
        xhr.onabort = () => { activeXhrRef.current = null; reject(new Error('Upload aborted')) }
        xhr.send(selectedFile)
      })

      const newVersionNum = (existingFile.current_version_num || 1) + 1
      await supabase.from('file_versions').delete().eq('file_id', existingFile.id)
      await supabase.from('file_versions').insert({
        file_id: existingFile.id,
        storage_provider: result.storage_provider || 'b2',
        storage_node_id: result.storage_node_id,
        b2_object_key: result.b2_object_key,
        version_number: newVersionNum,
      })
      await supabase.from('shared_files').update({
        current_version_num: newVersionNum,
        storage_provider: result.storage_provider || 'b2',
        storage_node_id: result.storage_node_id,
        b2_object_key: result.b2_object_key,
        file_size: selectedFile.size,
        mime_type: selectedFile.type || 'application/octet-stream',
        modified_at: new Date().toISOString(),
      }).eq('id', existingFile.id)

      toast.success(`Updated ${existingFile.file_name} to v${newVersionNum}`)
      loadFiles()
    } catch (err) {
      toast.error(err.message || 'Failed to upload new version')
    } finally {
      setUploading(false)
      setProcessingText(null)
      setUploadProgress(null)
      setUploadSpeed('')
    }
  }

  async function processFiles(filesSelected, skipDuplicateCheck = false) {
    const { data: b2Check } = await supabase
      .from('storage_nodes')
      .select('id')
      .eq('owner_user_id', user.id)
      .eq('is_active', true)
      .limit(1)
    if (!b2Check || b2Check.length === 0) {
      toast.error('Please connect a Backblaze B2 or Cloudflare R2 bucket in Settings first')
      return
    }

    const validFiles = filesSelected.filter(file => {
      const ext = file.name.split('.').pop().toLowerCase()
      return !blockedExtensions.includes(ext)
    })

    if (validFiles.length < filesSelected.length) {
      toast.error('Some files were skipped due to blocked file extensions.')
    }

    if (!skipDuplicateCheck && validFiles.length > 0 && viewMode === 'files') {
      const firstDupIdx = validFiles.findIndex(vf =>
        files.some(ef => !ef.is_folder && ef.file_name?.toLowerCase() === vf.name.toLowerCase())
      )
      if (firstDupIdx !== -1) {
        const dupFile = validFiles[firstDupIdx]
        const existingFile = files.find(ef => !ef.is_folder && ef.file_name?.toLowerCase() === dupFile.name.toLowerCase())
        const remainingFiles = validFiles.filter((_, idx) => idx !== firstDupIdx)
        setDuplicatePrompt({ file: dupFile, existingFile, remainingFiles })
        return
      }
    }

    let currentBatch = []

    for (const file of validFiles) {
      const item = {
        fileObj: file,
        dbParentId: currentFolder ? currentFolder.id : null,
      }
      currentBatch.push(item)
    }

    if (currentBatch.length > 0) {
      await uploadBatch(currentBatch)
    }
  }

  async function handleUpload(e) {
    const filesSelected = Array.from(e.target.files)
    if (filesSelected.length === 0) return
    await processFiles(filesSelected)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function handleDragEnter(e) {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current++
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true)
    }
  }

  function handleDragLeave(e) {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current--
    if (dragCounterRef.current === 0) {
      setIsDragging(false)
    }
  }

  function handleDragOver(e) {
    e.preventDefault()
    e.stopPropagation()
  }

  async function handleDrop(e) {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    dragCounterRef.current = 0

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const filesSelected = Array.from(e.dataTransfer.files)
      await processFiles(filesSelected)
      e.dataTransfer.clearData()
    }
  }

  async function handleUploadRemaining() {
    let currentBatch = []
    let remainingQueue = []
    const uploadLimit = import.meta.env.VITE_PROXY_URL ? 250 * 1024 * 1024 : 100 * 1024 * 1024
    let currentBatchSize = 0

    for (const item of uploadQueue) {
      const file = item.fileObj ? item.fileObj : item
      if (currentBatchSize + file.size <= uploadLimit) {
        currentBatch.push(item)
        currentBatchSize += file.size
      } else {
        remainingQueue.push(item)
      }
    }

    setUploadQueue(remainingQueue)

    if (currentBatch.length > 0) {
      await uploadBatch(currentBatch)
    }
  }

  async function handleCreateFolder() {
    if (!folderName.trim()) return
    setProcessingText('Creating folder...')
    try {
      const { error: insertError } = await supabase.from('shared_files').insert({
        user_id: user.id,
        storage_provider: 'b2',
        file_name: folderName.trim(),
        mime_type: 'application/vnd.neo.folder',
        is_folder: true,
        current_version_num: 1,
        sharing_status: 'private',
        parent_folder_id: currentFolder ? currentFolder.id : null,
      })

      if (insertError) throw insertError

      await supabase.from('activity_logs').insert({
        user_id: user.id,
        action: 'create_folder',
        details: `Created folder: ${folderName.trim()}`,
      })

      toast.success(`Folder ${folderName.trim()} created successfully`)
      setFolderCreateModal(false)
      loadFiles()
    } catch (err) {
      console.error(err)
      toast.error(formatErrorMessage(err))
    } finally {
      setProcessingText(null)
    }
  }

  async function handleFolderUpload(e) {
    const filesUploaded = Array.from(e.target.files)
    if (filesUploaded.length === 0) return

    const { data: b2Check } = await supabase
      .from('storage_nodes')
      .select('id')
      .eq('owner_user_id', user.id)
      .eq('is_active', true)
      .limit(1)
    if (!b2Check || b2Check.length === 0) {
      toast.error('Please connect your Backblaze B2 bucket in Settings first')
      return
    }

    isCancelledRef.current = false
    setUploading(true)
    setProcessingText('Analyzing folder structure...')

    try {
      const pathsToCreate = new Set()

      for (const file of filesUploaded) {
        if (!file.webkitRelativePath) continue
        const parts = file.webkitRelativePath.split('/')
        parts.pop()

        let currentPath = ''
        for (const part of parts) {
          currentPath = currentPath ? `${currentPath}/${part}` : part
          pathsToCreate.add(currentPath)
        }
      }

      const sortedPaths = Array.from(pathsToCreate).sort((a, b) => {
        const depthA = a.split('/').length
        const depthB = b.split('/').length
        return depthA - depthB
      })

      const pathLookup = {}

      for (const path of sortedPaths) {
        if (isCancelledRef.current) break
        const parts = path.split('/')
        const fName = parts[parts.length - 1]

        let parentDbId = currentFolder ? currentFolder.id : null

        if (parts.length > 1) {
          parts.pop()
          const parentPath = parts.join('/')
          const parentInfo = pathLookup[parentPath]
          if (parentInfo) {
            parentDbId = parentInfo.dbId
          }
        }

        setProcessingText(`Creating folder: ${path}...`)

        const { data: dbRow, error: insertError } = await supabase
          .from('shared_files')
          .insert({
            user_id: user.id,
            storage_provider: 'b2',
            file_name: fName,
            mime_type: 'application/vnd.neo.folder',
            is_folder: true,
            current_version_num: 1,
            sharing_status: 'private',
            parent_folder_id: parentDbId,
          })
          .select('id')
          .single()

        if (insertError) throw insertError

        pathLookup[path] = { dbId: dbRow.id, driveId: null }
      }

      if (isCancelledRef.current) {
        throw new Error('Upload cancelled')
      }

      const filesToUpload = filesUploaded.map(file => {
        const parts = file.webkitRelativePath.split('/')
        parts.pop()
        const folderPathStr = parts.join('/')

        const folderInfo = pathLookup[folderPathStr]
        return {
          fileObj: file,
          dbParentId: folderInfo?.dbId || null,
          driveParentId: null
        }
      })

      let currentBatch = []

      for (const item of filesToUpload) {
        if (isCancelledRef.current) break
        if (blockedExtensions.includes(item.fileObj.name.split('.').pop().toLowerCase())) {
          continue
        }

        currentBatch.push(item)
      }

      if (currentBatch.length > 0) {
        await uploadBatch(currentBatch)
      }

    } catch (err) {
      console.error(err)
      if (isCancelledRef.current) {
        toast.error('Upload cancelled')
      } else {
        toast.error(formatErrorMessage(err))
      }
    } finally {
      setUploading(false)
      setProcessingText(null)
      if (folderInputRef.current) folderInputRef.current.value = ''
    }
  }

  async function handleRename() {
    if (!newName.trim()) return
    setProcessingText('Renaming file...')
    try {
      const ext = renameModal.file_name.includes('.') ? renameModal.file_name.split('.').pop() : ''
      const fullName = renameModal.is_folder || !ext || newName.includes('.')
        ? newName.trim()
        : `${newName.trim()}.${ext}`

      const { error: updateError } = await supabase
        .from('shared_files')
        .update({ file_name: fullName, modified_at: new Date().toISOString() })
        .eq('id', renameModal.id)
      if (updateError) throw updateError

      await supabase.from('activity_logs').insert({
        user_id: user.id,
        action: 'rename',
        details: `Renamed file to: ${fullName}`,
      })

      toast.success('File renamed successfully')
      setRenameModal(null)
      loadFiles()
    } catch (err) {
      toast.error(formatErrorMessage(err))
    } finally {
      setProcessingText(null)
    }
  }

  async function handleDelete() {
    if (viewMode === 'files') {
      setProcessingText('Moving to Recycle Bin...')
      try {
        const { error } = await supabase
          .from('shared_files')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', deleteConfirm.id)

        if (error) throw error

        await supabase.from('activity_logs').insert({
          user_id: user.id,
          action: 'trash_file',
          details: `Moved to Recycle Bin: ${deleteConfirm.file_name}`,
        })

        toast.success('Moved to Recycle Bin')
        setDeleteConfirm(null)
        loadFiles()
      } catch (err) {
        toast.error(formatErrorMessage(err))
      } finally {
        setProcessingText(null)
      }
    } else {
      setProcessingText('Permanently deleting...')
      try {
        const { data: { session } } = await supabase.auth.getSession()
        const token = session?.access_token
        const proxyUrl = (import.meta.env.VITE_PROXY_URL || 'https://api.neofilestransfer.site').replace(/\/$/, '')

        if (deleteConfirm.storage_provider === 'b2' && deleteConfirm.storage_node_id && deleteConfirm.b2_object_key) {
          await fetch(`${proxyUrl}/b2/object`, {
            method: 'DELETE',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              node_id: deleteConfirm.storage_node_id,
              object_key: deleteConfirm.b2_object_key,
              file_size: deleteConfirm.file_size || 0,
            }),
          }).catch(err => console.warn('B2 delete warning:', err))
        }

        // Delete versions first
        await supabase.from('file_versions').delete().eq('file_id', deleteConfirm.id)
        // Delete custom links
        await supabase.from('custom_share_links').delete().eq('file_id', deleteConfirm.id)
        // Delete logs
        await supabase.from('file_download_logs').delete().eq('file_id', deleteConfirm.id)
        // Delete file record
        await supabase.from('shared_files').delete().eq('id', deleteConfirm.id)

        await supabase.from('activity_logs').insert({
          user_id: user.id,
          action: 'delete_permanently',
          details: `Permanently deleted: ${deleteConfirm.file_name}`,
        })

        toast.success('File deleted permanently')
        setDeleteConfirm(null)
        loadFiles()
      } catch (err) {
        toast.error(formatErrorMessage(err))
      } finally {
        setProcessingText(null)
      }
    }
  }

  async function toggleSharing(file) {
    const newStatus = file.sharing_status === 'public' ? 'private' : 'public'
    setProcessingText(newStatus === 'public' ? 'Making file public...' : 'Making file private...')
    try {
      await supabase
        .from('shared_files')
        .update({ sharing_status: newStatus })
        .eq('id', file.id)

      await supabase.from('activity_logs').insert({
        user_id: user.id,
        action: 'share',
        details: `Toggled sharing to ${newStatus}: ${file.file_name}`,
      })

      toast.success(`File is now ${newStatus}`)
      loadFiles()
    } catch (err) {
      toast.error(formatErrorMessage(err))
    } finally {
      setProcessingText(null)
    }
  }

  const filteredFiles = files
    .filter(f => f.file_name?.toLowerCase().includes(search.toLowerCase()))
    .filter(f => {
      if (tagFilter === 'all') return true
      if (tagFilter === 'starred') return Boolean(f.is_starred)
      return f.file_tag === tagFilter
    })
    .sort((a, b) => {
      if (a.is_folder && !b.is_folder) return -1
      if (!a.is_folder && b.is_folder) return 1
      if (a.is_starred && !b.is_starred) return -1
      if (!a.is_starred && b.is_starred) return 1
      return 0
    })

  const isApkFile = (file) =>
    !file.is_folder &&
    (file.file_name?.toLowerCase().endsWith('.apk') || file.mime_type === 'application/vnd.android.package-archive')

  async function handleOpenVersionApi(file) {
    let targetFile = file
    const updates = {}
    if (!targetFile.version_api_key) {
      updates.version_api_key = `apk_${crypto.randomUUID().replace(/-/g, '').substring(0, 16)}`
      updates.apk_version = targetFile.apk_version || 'v1.0.1'
    }
    if (!targetFile.unique_share_hash) {
      updates.unique_share_hash = Date.now().toString(36) + Math.random().toString(36).substring(2, 8) + file.id.substring(0, 6)
      updates.sharing_status = 'public'
    }
    if (Object.keys(updates).length > 0) {
      updates.modified_at = new Date().toISOString()
      const { error } = await supabase
        .from('shared_files')
        .update(updates)
        .eq('id', file.id)
      if (!error) {
        targetFile = { ...file, ...updates }
        setFiles(prev => prev.map(f => (f.id === file.id ? targetFile : f)))
      }
    }
    setVersionApiModalFile(targetFile)
  }

  async function handleDirectDownload(file) {
    try {
      let targetHash = file.unique_share_hash
      if (!targetHash) {
        targetHash = Date.now().toString(36) + Math.random().toString(36).substring(2, 8) + file.id.substring(0, 6)
        const { error } = await supabase
          .from('shared_files')
          .update({ unique_share_hash: targetHash, sharing_status: 'public', modified_at: new Date().toISOString() })
          .eq('id', file.id)
        if (error) throw error
        setFiles(prev => prev.map(f => (f.id === file.id ? { ...f, unique_share_hash: targetHash, sharing_status: 'public' } : f)))
      } else if (file.sharing_status === 'private') {
        toast.error('File is Private — make it Public in Share to download')
        setShareModal(file)
        return
      }
      const url = generateDirectDownloadUrl(targetHash, file.is_folder, file.file_size, true)
      const a = document.createElement('a')
      a.href = url
      a.download = file.is_folder ? `${file.file_name}.zip` : file.file_name
      a.rel = 'noopener noreferrer'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      toast.success(`Starting download: ${file.file_name}`)
    } catch (err) {
      toast.error(err.message || 'Failed to start download')
    }
  }

  function getIconComponent(file) {
    if (file.is_folder) return Folder
    const mimeType = file.mime_type
    const type = mimeType?.startsWith('image/') ? 'image' :
      mimeType?.startsWith('video/') ? 'video' :
        mimeType?.includes('pdf') ? 'file-text' :
          mimeType?.includes('zip') ? 'archive' :
            mimeType?.includes('spreadsheet') ? 'table' :
              mimeType?.includes('presentation') ? 'presentation' : 'file'
    const Icon = ICON_MAP[type] || File
    return Icon
  }

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="space-y-4 flex flex-col min-h-[calc(100vh-150px)] lg:min-h-[calc(100vh-180px)] relative"
    >
      {isDragging && viewMode === 'files' && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-6 pointer-events-none">
          <div className="w-full max-w-md rounded-3xl bg-card/95 backdrop-blur-md border-2 border-dashed border-primary/70 shadow-2xl px-8 py-10 flex flex-col items-center text-center">
            {/* Animated Dropping File Motion Graphic */}
            <div className="relative w-24 h-24 mb-5 flex items-center justify-center">
              <span className="absolute inset-0 rounded-full bg-primary/15 animate-ping" />
              <span className="absolute inset-2 rounded-2xl bg-primary/10 border border-primary/25" />
              <div className="relative flex flex-col items-center justify-center">
                <div className="animate-bounce text-primary">
                  <Upload size={38} strokeWidth={2.2} />
                </div>
                <div className="w-10 h-1.5 rounded-full bg-primary/40 mt-1 animate-pulse" />
              </div>
            </div>
            <h3 className="text-2xl font-bold text-foreground font-['Space_Grotesk'] tracking-tight">
              Drop Here
            </h3>
            <p className="text-sm text-muted-foreground mt-1.5">
              Release to upload files directly to <span className="font-semibold text-foreground">{currentFolder ? currentFolder.file_name : 'Root'}</span>
            </p>
          </div>
        </div>
      )}

      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        {/* Title / Breadcrumb navigation */}
        <div className="flex flex-wrap items-center gap-3">
          {viewMode === 'files' ? (
            <div className="flex flex-wrap items-center gap-2 text-base md:text-lg font-bold text-foreground">
              <button
                onClick={handleNavigateRoot}
                className="hover:text-primary-400 transition-colors duration-200 text-left flex items-center gap-2"
              >
                <Folder size={19} className="text-primary" />
                Root
              </button>
              {folderPath.map((folder, index) => (
                <span key={folder.id} className="flex items-center gap-1.5">
                  <ChevronRight size={16} className="text-gray-500" />
                  <button
                    onClick={() => handleNavigateBreadcrumb(folder, index)}
                    className="hover:text-primary-400 transition-colors duration-200 text-left"
                  >
                    {folder.file_name}
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              <h1 className="text-xl md:text-2xl font-bold text-foreground font-['Space_Grotesk'] flex items-center gap-2">
                <Trash size={20} className="text-red-400" />
                Recycle Bin
              </h1>
              <span className="text-xs text-muted-foreground">
                Items in Recycle Bin are stored safely until permanently removed
              </span>
            </div>
          )}
        </div>

        {viewMode === 'files' ? (
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              multiple
              accept="audio/*,video/*,image/*,.pdf,.docx,.doc,.xlsx,.xls,.pptx,.ppt,.jpg,.jpeg,.png,.gif,.webp,.svg,.bmp,.ico,.mp4,.mkv,.mov,.avi,.webm,.mp3,.wav,.ogg,.m4a,.aac,.flac,.wma,.opus,.zip,.rar,.tar,.gz,.7z,.apk,.xapk,.txt,.json,.js,.ts,.html,.css,.md,.log,.py,.dart,.sql,.xml,.yaml,.yml"
              onChange={handleUpload}
            />
            <input
              ref={folderInputRef}
              type="file"
              className="hidden"
              webkitdirectory="true"
              directory="true"
              multiple
              onChange={handleFolderUpload}
            />

            <button
              onClick={() => setFolderCreateModal(true)}
              disabled={uploading}
              className="btn-secondary flex items-center gap-2 text-sm"
            >
              <Plus size={16} />
              New Folder
            </button>

            <button
              onClick={() => folderInputRef.current?.click()}
              disabled={uploading}
              className="btn-secondary flex items-center gap-2 text-sm"
            >
              <Folder size={16} />
              Upload Folder
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="btn-primary flex items-center gap-2 text-sm"
            >
              <Upload size={16} />
              {uploading ? 'Uploading...' : 'Upload Files'}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {files.length > 0 && (
              <button
                onClick={() => {
                  setSelectedIds(new Set(files.map(f => f.id)))
                  setBulkDeleteConfirm(true)
                }}
                className="btn-danger flex items-center gap-2 text-xs py-2 px-3"
              >
                <Trash2 size={14} /> Empty Recycle Bin
              </button>
            )}
          </div>
        )}
      </div>

      {/* Search & Sort */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search files..."
            className="input-field pl-10"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2">
          <SortAsc size={16} className="text-gray-400" />
          <select
            className="input-field w-auto text-sm"
            value={`${sortBy}-${sortDir}`}
            onChange={e => {
              const [by, dir] = e.target.value.split('-')
              setSortBy(by)
              setSortDir(dir)
              loadFiles()
            }}
          >
            <option value="created_at-desc">Newest First</option>
            <option value="created_at-asc">Oldest First</option>
            <option value="file_name-asc">Name A-Z</option>
            <option value="file_name-desc">Name Z-A</option>
            <option value="file_size-desc">Largest First</option>
            <option value="file_size-asc">Smallest First</option>
          </select>
          <div className="flex items-center bg-muted/60 p-1 rounded-xl border border-border ml-1">
            <button
              type="button"
              onClick={() => { setFileLayout('list'); localStorage.setItem('filesLayout', 'list') }}
              className={`p-1.5 rounded-lg transition-all ${fileLayout === 'list'
                ? 'bg-card text-foreground shadow-sm border border-border'
                : 'text-muted-foreground hover:text-foreground'}`}
              title="List View"
            >
              <List size={16} />
            </button>
            <button
              type="button"
              onClick={() => { setFileLayout('grid'); localStorage.setItem('filesLayout', 'grid') }}
              className={`p-1.5 rounded-lg transition-all ${fileLayout === 'grid'
                ? 'bg-card text-foreground shadow-sm border border-border'
                : 'text-muted-foreground hover:text-foreground'}`}
              title="Grid View"
            >
              <LayoutGrid size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Quick Filter Pills (Starred & Tags) */}
      {viewMode === 'files' && (
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: 'All' },
            { id: 'starred', label: '★ Starred' },
            { id: 'Beta', label: 'Beta' },
            { id: 'Release', label: 'Release' },
            { id: 'Backup', label: 'Backup' },
            { id: 'Important', label: 'Important' },
          ].map(pill => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setTagFilter(pill.id)}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition-all ${
                tagFilter === pill.id
                  ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                  : 'bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted/60'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      )}

      {/* File List */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filteredFiles.length === 0 ? (
        <div className="card text-center py-12">
          <FileText size={48} className="mx-auto text-muted-foreground/50 mb-4" />
          <p className="text-gray-400">No files yet. Upload your first file to get started.</p>
        </div>
      ) : (
        <div className="bg-dark-600 rounded-xl border border-dark-300 overflow-hidden flex-1 flex flex-col">
          {/* Selection Toolbar */}
          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 sm:px-4 py-2.5 bg-primary/10 border-b border-primary/20 animate-fade-in">
              <span className="text-xs sm:text-sm font-semibold text-primary flex items-center gap-2 whitespace-nowrap">
                <CheckSquare size={15} />
                {selectedIds.size} selected
              </span>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {viewMode === 'files' ? (
                  <>
                    <button
                      onClick={handleBatchZipDownload}
                      className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-primary/15 text-primary border border-primary/25 text-xs font-semibold hover:bg-primary/25 transition-all whitespace-nowrap"
                    >
                      <Archive size={13} /> Download .ZIP
                    </button>
                    <button
                      onClick={() => { loadAllFolders(); setMoveModal(true) }}
                      className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-indigo-500/15 text-indigo-500 border border-indigo-500/25 text-xs font-semibold hover:bg-indigo-500/25 transition-all whitespace-nowrap"
                    >
                      <FolderInput size={13} /> Move
                    </button>
                    <button
                      onClick={() => setBulkDeleteConfirm(true)}
                      className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-red-500/10 text-red-500 border border-red-500/25 text-xs font-semibold hover:bg-red-500/20 transition-all whitespace-nowrap"
                    >
                      <Trash2 size={13} /> Trash
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={handleBulkRestore}
                      className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-500 border border-emerald-500/25 text-xs font-semibold hover:bg-emerald-500/25 transition-all whitespace-nowrap"
                    >
                      <RotateCcw size={13} /> Restore
                    </button>
                    <button
                      onClick={() => setBulkDeleteConfirm(true)}
                      className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-red-500/15 text-red-500 border border-red-500/25 text-xs font-semibold hover:bg-red-500/25 transition-all whitespace-nowrap"
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </>
                )}
                <button
                  onClick={() => setSelectedIds(new Set())}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-all"
                  title="Clear selection"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}
          {/* Mobile List View (< md when fileLayout === 'list') */}
          <div className={`${fileLayout === 'list' ? 'md:hidden' : 'hidden'} divide-y divide-border`}>
            {filteredFiles.map((file, idx) => {
              const Icon = getIconComponent(file)
              const isSelected = selectedIds.has(file.id)
              return (
                <div
                  key={`mobile-${file.id}`}
                  className={`p-3.5 transition-colors ${isSelected ? 'bg-primary/5' : 'hover:bg-muted/30'}`}
                >
                  <div className="flex items-start gap-3">
                    <button
                      onClick={(e) => { e.stopPropagation(); toggleSelect(file.id, idx, e) }}
                      className="mt-1 text-muted-foreground hover:text-primary transition-colors flex-shrink-0"
                    >
                      {isSelected ? <CheckSquare size={18} className="text-primary" /> : <Square size={18} />}
                    </button>
                    <div
                      className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer"
                      onClick={() => {
                        if (file.is_folder) {
                          handleOpenFolder(file)
                        } else if (viewMode === 'files') {
                          setPreviewModalFile(file)
                        }
                      }}
                    >
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 border ${isSelected ? 'bg-primary/15 border-primary/30' : 'bg-muted/60 border-border'}`}>
                        <Icon size={18} className={isSelected ? 'text-primary' : 'text-muted-foreground'} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate flex items-center gap-1.5">
                          <span className="truncate">{file.file_name}</span>
                          {file.file_tag && FILE_TAGS[file.file_tag] && (
                            <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold border flex-shrink-0 ${FILE_TAGS[file.file_tag]}`}>
                              {file.file_tag}
                            </span>
                          )}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5 text-xs text-muted-foreground">
                          <span>{file.is_folder ? 'Folder' : formatFileSize(file.file_size || 0)}</span>
                          {!file.is_folder && <span>• v{file.current_version_num}</span>}
                        </div>
                      </div>
                    </div>
                    {viewMode === 'files' ? (
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border flex-shrink-0 ${file.sharing_status === 'public'
                        ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                        : 'bg-amber-500/10 text-amber-500 border-amber-500/20'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${file.sharing_status === 'public' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                        {file.sharing_status}
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-500/10 text-red-500 border border-red-500/20 flex-shrink-0">
                        Trash
                      </span>
                    )}
                  </div>

                  {/* Mobile Quick Actions */}
                  <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-border/60">
                    {viewMode === 'files' ? (
                      <>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setInfoModalFile(file)}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10"
                            title="File Info"
                          >
                            <Info size={16} />
                          </button>
                          <button
                            onClick={() => toggleStar(file)}
                            className={`p-1.5 rounded-lg transition-colors ${file.is_starred ? 'text-amber-400 bg-amber-500/10' : 'text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                            title={file.is_starred ? 'Unstar' : 'Star file'}
                          >
                            <Star size={16} className={file.is_starred ? 'fill-amber-400' : ''} />
                          </button>
                          <button
                            onClick={() => handleDirectDownload(file)}
                            className="p-1.5 rounded-lg text-emerald-500 hover:bg-emerald-500/10"
                            title="Download"
                          >
                            <Download size={16} />
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => setActionSheetFile(file)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-primary/10 hover:bg-primary/20 text-primary flex items-center gap-1"
                            title="Share, Versions & API"
                          >
                            <MoreVertical size={14} /> Actions
                          </button>
                          <button
                            onClick={() => setDeleteConfirm(file)}
                            className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10"
                            title="Move to Trash"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => handleRestore(file)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 flex items-center gap-1"
                        >
                          <RotateCcw size={13} /> Restore
                        </button>
                        <button
                          onClick={() => setDeleteConfirm(file)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-red-500/10 text-red-500 hover:bg-red-500/20 flex items-center gap-1"
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Grid View (All screens when fileLayout === 'grid') */}
          {fileLayout === 'grid' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 p-4 flex-grow content-start">
              {filteredFiles.map((file, idx) => {
                const Icon = getIconComponent(file)
                const isSelected = selectedIds.has(file.id)
                return (
                  <div
                    key={`grid-${file.id}`}
                    onDoubleClick={() => {
                      if (file.is_folder) handleOpenFolder(file)
                      else if (file.unique_share_hash && viewMode === 'files') setPreviewModalFile(file)
                    }}
                    className={`group rounded-2xl border p-4 flex flex-col justify-between transition-all ${isSelected
                      ? 'bg-primary/5 border-primary/40 shadow-sm'
                      : 'bg-card border-border hover:border-primary/30 hover:shadow-md'
                      }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleSelect(file.id, idx, e) }}
                          className="text-muted-foreground hover:text-primary transition-colors"
                        >
                          {isSelected ? <CheckSquare size={17} className="text-primary" /> : <Square size={17} />}
                        </button>
                        {viewMode === 'files' ? (
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${file.sharing_status === 'public'
                            ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-500 border-amber-500/20'}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${file.sharing_status === 'public' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                            {file.sharing_status}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-500/10 text-red-500 border border-red-500/20">
                            In Trash
                          </span>
                        )}
                      </div>

                      <div
                        className="cursor-pointer flex items-center gap-3 mb-3"
                        onClick={() => {
                          if (file.is_folder) handleOpenFolder(file)
                          else if (viewMode === 'files') setPreviewModalFile(file)
                        }}
                      >
                        <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 border transition-colors ${isSelected ? 'bg-primary/15 border-primary/30' : 'bg-muted/60 border-border group-hover:bg-primary/10'}`}>
                          <Icon size={20} className={isSelected ? 'text-primary' : 'text-muted-foreground group-hover:text-primary'} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-foreground group-hover:text-primary truncate transition-colors flex items-center gap-1.5" title={file.file_name}>
                            <span className="truncate">{file.file_name}</span>
                            {file.file_tag && FILE_TAGS[file.file_tag] && (
                              <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold border flex-shrink-0 ${FILE_TAGS[file.file_tag]}`}>
                                {file.file_tag}
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {file.is_folder ? 'Folder' : `${formatFileSize(file.file_size || 0)} • v${file.current_version_num}`}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-border/70">
                      <button
                        type="button"
                        onClick={() => setInfoModalFile(file)}
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                        title="File Info"
                      >
                        <Info size={16} />
                      </button>
                      <div className="flex items-center gap-1">
                        {viewMode === 'files' ? (
                          <>
                            <button
                              onClick={() => toggleStar(file)}
                              className={`p-1.5 rounded-lg transition-colors ${file.is_starred ? 'text-amber-400 bg-amber-500/10' : 'text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                              title={file.is_starred ? 'Unstar' : 'Star file'}
                            >
                              <Star size={16} className={file.is_starred ? 'fill-amber-400' : ''} />
                            </button>
                            <button
                              onClick={() => handleDirectDownload(file)}
                              className="p-1.5 rounded-lg text-emerald-500 hover:bg-emerald-500/10 transition-colors"
                              title="Download"
                            >
                              <Download size={16} />
                            </button>
                            <button
                              onClick={() => setActionSheetFile(file)}
                              className="p-1.5 rounded-lg text-primary hover:bg-primary/10 transition-colors"
                              title="Share, Versions & Version API"
                            >
                              <MoreVertical size={16} />
                            </button>
                            <button
                              onClick={() => setDeleteConfirm(file)}
                              className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                              title="Move to Trash"
                            >
                              <Trash2 size={16} />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => handleRestore(file)}
                              className="p-1.5 rounded-lg text-emerald-500 hover:bg-emerald-500/10 transition-colors"
                              title="Restore"
                            >
                              <RotateCcw size={15} />
                            </button>
                            <button
                              onClick={() => setDeleteConfirm(file)}
                              className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                              title="Delete Permanently"
                            >
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div className={`${fileLayout === 'grid' ? 'hidden' : 'hidden md:block'} overflow-x-auto flex-grow min-h-[280px]`}>
            <table className="w-full">
              <thead>
                <tr className="bg-dark-500 border-b border-dark-300">
                  <th className="px-4 py-3 w-10">
                    <button
                      onClick={toggleSelectAll}
                      className="text-gray-400 hover:text-primary-400 transition-colors"
                      title={selectedIds.size === filteredFiles.length ? 'Deselect all' : 'Select all'}
                    >
                      {selectedIds.size === filteredFiles.length && filteredFiles.length > 0
                        ? <CheckSquare size={16} className="text-primary-400" />
                        : <Square size={16} />}
                    </button>
                  </th>
                  <th className="text-left text-xs font-medium text-gray-400 uppercase tracking-wider px-4 py-3">File</th>
                  <th className="text-left text-xs font-medium text-gray-400 uppercase tracking-wider px-4 py-3 hidden sm:table-cell">Size</th>
                  <th className="text-left text-xs font-medium text-gray-400 uppercase tracking-wider px-4 py-3 hidden md:table-cell">Version</th>
                  <th className="text-left text-xs font-medium text-gray-400 uppercase tracking-wider px-4 py-3">Status</th>
                  <th className="text-left text-xs font-medium text-gray-400 uppercase tracking-wider px-4 py-3 hidden lg:table-cell">Date</th>
                  <th className="text-left text-xs font-medium text-gray-400 uppercase tracking-wider px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-400">
                {filteredFiles.map((file, idx) => {
                  const Icon = getIconComponent(file)
                  const isSelected = selectedIds.has(file.id)
                  return (
                    <tr
                      key={file.id}
                      className={`transition-colors duration-100 ${isSelected ? 'bg-primary-500/8 hover:bg-primary-500/12' : 'hover:bg-dark-500'
                        }`}
                      onDoubleClick={() => {
                        if (file.is_folder) {
                          handleOpenFolder(file)
                        } else if (file.unique_share_hash && viewMode === 'files') {
                          setPreviewModalFile(file)
                        }
                      }}
                    >
                      {/* Checkbox */}
                      <td className="px-4 py-3 w-10">
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleSelect(file.id, idx, e) }}
                          className="text-gray-500 hover:text-primary-400 transition-colors"
                        >
                          {isSelected
                            ? <CheckSquare size={16} className="text-primary-400" />
                            : <Square size={16} />}
                        </button>
                      </td>
                      <td
                        className="px-4 py-3 cursor-pointer group"
                        onClick={() => {
                          if (file.is_folder) {
                            handleOpenFolder(file)
                          } else if (viewMode === 'files') {
                            setPreviewModalFile(file)
                          }
                        }}
                      >
                        <div className="flex items-center gap-3">
                          <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 transition-all ${isSelected ? 'bg-primary-500/20' : 'bg-dark-500 group-hover:bg-primary-500/15'
                            }`}>
                            <Icon size={16} className={`transition-colors ${isSelected ? 'text-primary-400' : 'text-gray-400 group-hover:text-primary-400'}`} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="text-sm font-medium text-foreground group-hover:text-primary transition-colors text-left truncate flex items-center gap-2 w-full">
                              <span className="truncate">{file.file_name}</span>
                              {file.is_starred && (
                                <Star size={13} className="text-amber-400 fill-amber-400 flex-shrink-0" />
                              )}
                              {file.file_tag && FILE_TAGS[file.file_tag] && (
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border flex-shrink-0 ${FILE_TAGS[file.file_tag]}`}>
                                  {file.file_tag}
                                </span>
                              )}
                            </span>
                            <p className="text-xs text-muted-foreground group-hover:text-foreground/80 transition-colors">
                              {file.is_folder ? 'Folder' : getExtension(file.file_name)}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-400 hidden sm:table-cell">
                        {file.is_folder ? '—' : formatFileSize(file.file_size || 0)}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-400 hidden md:table-cell">
                        {file.is_folder ? '—' : `v${file.current_version_num}`}
                      </td>
                      <td className="px-4 py-3">
                        {viewMode === 'files' ? (
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${file.sharing_status === 'public'
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                            }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${file.sharing_status === 'public' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                              }`} />
                            {file.sharing_status}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-500/10 text-red-400 border border-red-500/20">
                            In Trash
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-400 hidden lg:table-cell">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-foreground/80">{formatDate(file.created_at)}</span>
                          {file.current_version_num > 1 && file.modified_at && (
                            <span className="text-[11px] text-indigo-400/80 font-medium">
                              Modified: {formatDate(file.modified_at)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div
                          className="relative"
                          onMouseEnter={() => {
                            if (menuLeaveTimerRef.current) clearTimeout(menuLeaveTimerRef.current)
                          }}
                          onMouseLeave={() => {
                            if (activeMenu === file.id) {
                              menuLeaveTimerRef.current = setTimeout(() => {
                                setActiveMenu(null)
                              }, 150)
                            }
                          }}
                        >
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              if (menuLeaveTimerRef.current) clearTimeout(menuLeaveTimerRef.current)
                              if (activeMenu === file.id) {
                                setActiveMenu(null)
                              } else {
                                const rect = e.currentTarget.getBoundingClientRect()
                                const spaceBelow = window.innerHeight - rect.bottom
                                const openUp = spaceBelow < 340
                                setMenuPosition({
                                  openUp,
                                  top: openUp ? undefined : Math.round(rect.bottom + 4),
                                  bottom: openUp ? Math.round(window.innerHeight - rect.top + 4) : undefined,
                                  right: Math.max(12, Math.round(window.innerWidth - rect.right)),
                                })
                                setActiveMenu(file.id)
                              }
                            }}
                            className={`p-1.5 rounded-lg transition-colors ${
                              activeMenu === file.id
                                ? 'bg-primary/15 text-primary'
                                : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                            }`}
                          >
                            <MoreVertical size={16} />
                          </button>
                          {activeMenu === file.id && (
                            <div
                              ref={menuRef}
                              onClick={(e) => e.stopPropagation()}
                              onMouseEnter={() => {
                                if (menuLeaveTimerRef.current) clearTimeout(menuLeaveTimerRef.current)
                              }}
                              onMouseLeave={() => {
                                menuLeaveTimerRef.current = setTimeout(() => {
                                  setActiveMenu(null)
                                }, 150)
                              }}
                              style={{
                                top: menuPosition.top,
                                bottom: menuPosition.bottom,
                                right: menuPosition.right,
                              }}
                              className="fixed w-60 bg-card/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-border p-1.5 z-[80]"
                            >
                              <div className="px-3 py-2 mb-1 border-b border-border/70">
                                <p className="text-xs font-semibold text-foreground truncate">{file.file_name}</p>
                                <p className="text-[11px] text-muted-foreground mt-0.5">
                                  {file.is_folder ? 'Folder' : `${formatFileSize(file.file_size || 0)} • v${file.current_version_num || 1}`}
                                </p>
                              </div>
                              {viewMode === 'files' ? (
                                <div className="space-y-0.5">
                                  {!file.is_folder && (
                                    <button
                                      onClick={() => {
                                        setPreviewModalFile(file)
                                        setActiveMenu(null)
                                      }}
                                      className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-medium text-foreground hover:bg-muted transition-colors"
                                    >
                                      <Eye size={15} className="text-indigo-400" />
                                      Preview File
                                    </button>
                                  )}
                                  <button
                                    onClick={() => {
                                      setShareModal(file)
                                      setActiveMenu(null)
                                    }}
                                    className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-medium text-foreground hover:bg-muted transition-colors"
                                  >
                                    <Share2 size={15} className="text-primary" />
                                    Share &amp; Security Links
                                  </button>
                                  {!file.is_folder && (
                                    <button
                                      onClick={() => {
                                        setAnalyticsModalFile(file)
                                        setActiveMenu(null)
                                      }}
                                      className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-medium text-foreground hover:bg-muted transition-colors"
                                    >
                                      <BarChart2 size={15} className="text-emerald-400" />
                                      View Analytics
                                    </button>
                                  )}
                                  <div className="my-1 border-t border-border/60" />
                                  <button
                                    onClick={() => {
                                      toggleStar(file)
                                      setActiveMenu(null)
                                    }}
                                    className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-medium text-foreground hover:bg-muted transition-colors"
                                  >
                                    <Star size={15} className={file.is_starred ? 'text-amber-400 fill-amber-400' : 'text-amber-400'} />
                                    {file.is_starred ? 'Unstar File' : 'Star / Pin File'}
                                  </button>
                                  <button
                                    onClick={() => {
                                      setTagModalFile(file)
                                      setActiveMenu(null)
                                    }}
                                    className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-medium text-foreground hover:bg-muted transition-colors"
                                  >
                                    <Tag size={15} className="text-sky-400" />
                                    Set Label / Tag
                                  </button>
                                  <button
                                    onClick={() => {
                                      setRenameModal(file)
                                      setNewName(file.file_name.replace(/\.[^/.]+$/, ''))
                                      setActiveMenu(null)
                                    }}
                                    className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-medium text-foreground hover:bg-muted transition-colors"
                                  >
                                    <Pencil size={15} className="text-muted-foreground" />
                                    Rename
                                  </button>
                                  {!file.is_folder && (
                                    <button
                                      onClick={() => {
                                        if (onViewVersions) {
                                          onViewVersions(file.id)
                                        } else {
                                          navigate(`/dashboard/files/${file.id}/versions`)
                                        }
                                        setActiveMenu(null)
                                      }}
                                      className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-medium text-foreground hover:bg-muted transition-colors"
                                    >
                                      <History size={15} className="text-indigo-400" />
                                      Manage Versions
                                    </button>
                                  )}
                                  {!file.is_folder && (file.file_name?.toLowerCase().endsWith('.apk') || file.mime_type === 'application/vnd.android.package-archive') && (
                                    <button
                                      onClick={async () => {
                                        let targetFile = file
                                        const updates = {}
                                        if (!targetFile.version_api_key) {
                                          updates.version_api_key = `apk_${crypto.randomUUID().replace(/-/g, '').substring(0, 16)}`
                                          updates.apk_version = targetFile.apk_version || 'v1.0.1'
                                        }
                                        if (!targetFile.unique_share_hash) {
                                          updates.unique_share_hash = Date.now().toString(36) + Math.random().toString(36).substring(2, 8) + file.id.substring(0, 6)
                                          updates.sharing_status = 'public'
                                        }

                                        if (Object.keys(updates).length > 0) {
                                          updates.modified_at = new Date().toISOString()
                                          const { error } = await supabase
                                            .from('shared_files')
                                            .update(updates)
                                            .eq('id', file.id)

                                          if (!error) {
                                            targetFile = { ...file, ...updates }
                                            setFiles(prev => prev.map(f => f.id === file.id ? targetFile : f))
                                          }
                                        }
                                        setVersionApiModalFile(targetFile)
                                        setActiveMenu(null)
                                      }}
                                      className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-semibold text-emerald-500 hover:bg-emerald-500/10 transition-colors"
                                    >
                                      <Code2 size={15} />
                                      Get Version API
                                    </button>
                                  )}
                                  <div className="my-1 border-t border-border/60" />
                                  <button
                                    onClick={() => {
                                      setDeleteConfirm(file)
                                      setActiveMenu(null)
                                    }}
                                    className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-medium text-red-500 hover:bg-red-500/10 transition-colors"
                                  >
                                    <Trash2 size={15} />
                                    Move to Trash
                                  </button>
                                </div>
                              ) : (
                                <div className="space-y-0.5">
                                  <button
                                    onClick={() => {
                                      handleRestore(file)
                                      setActiveMenu(null)
                                    }}
                                    className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-medium text-emerald-500 hover:bg-emerald-500/10 transition-colors"
                                  >
                                    <RotateCcw size={15} />
                                    Restore to My Files
                                  </button>
                                  <button
                                    onClick={() => {
                                      setDeleteConfirm(file)
                                      setActiveMenu(null)
                                    }}
                                    className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-[13px] font-medium text-red-500 hover:bg-red-500/10 transition-colors"
                                  >
                                    <Trash2 size={15} />
                                    Delete Permanently
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {renameModal && (
        <Modal onClose={() => setRenameModal(null)}>
          <h3 className="font-semibold text-foreground mb-4">Rename File</h3>
          <input
            type="text"
            className="input-field mb-4"
            value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleRename() }}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button className="btn-secondary text-sm" onClick={() => setRenameModal(null)}>Cancel</button>
            <button className="btn-primary text-sm" onClick={handleRename}>Rename</button>
          </div>
        </Modal>
      )}

      {/* Delete Confirm Modal (single) */}
      {deleteConfirm && (
        <Modal onClose={() => setDeleteConfirm(null)}>
          <h3 className="font-semibold text-foreground mb-2">Delete File</h3>
          <p className="text-sm text-gray-400 mb-4">
            Are you sure you want to delete <strong>{deleteConfirm.file_name}</strong>?
            This action cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <button className="btn-secondary text-sm" onClick={() => setDeleteConfirm(null)}>Cancel</button>
            <button className="btn-danger text-sm" onClick={handleDelete}>Delete</button>
          </div>
        </Modal>
      )}

      {/* Bulk Delete Confirm Modal */}
      {bulkDeleteConfirm && (
        <Modal onClose={() => setBulkDeleteConfirm(false)}>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center justify-center text-red-400">
              <Trash2 size={18} />
            </div>
            <div>
              <h3 className="font-semibold text-foreground">Delete {selectedIds.size} item(s)?</h3>
              <p className="text-xs text-gray-400">This cannot be undone.</p>
            </div>
          </div>
          <p className="text-sm text-gray-400 mb-5">
            You are about to permanently delete <strong className="text-foreground">{selectedIds.size}</strong> selected file(s) and/or folder(s). All contents and sub-files will also be deleted.
          </p>
          <div className="flex justify-end gap-2">
            <button className="btn-secondary text-sm" onClick={() => setBulkDeleteConfirm(false)}>Cancel</button>
            <button className="btn-danger text-sm" onClick={handleBulkDelete}>Delete All</button>
          </div>
        </Modal>
      )}

      {/* Move To Modal */}
      {moveModal && (
        <Modal onClose={() => setMoveModal(false)}>
          <h3 className="font-semibold text-foreground mb-1 text-lg font-['Space_Grotesk']">Move {selectedIds.size} item(s) to...</h3>
          <p className="text-xs text-gray-400 mb-4">Select a destination folder</p>
          <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
            {/* Root option */}
            <button
              onClick={() => handleBulkMove(null)}
              disabled={currentFolder === null}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-left transition-all ${currentFolder === null
                ? 'opacity-40 cursor-not-allowed bg-dark-500'
                : 'hover:bg-dark-500 text-foreground'
                }`}
            >
              <Folder size={16} className="text-yellow-400 flex-shrink-0" />
              <span className="font-medium">Root (My Files)</span>
              {currentFolder === null && <span className="ml-auto text-xs text-gray-500">current</span>}
            </button>
            {/* All folders */}
            {allFolders
              .filter(f => !selectedIds.has(f.id))
              .map(folder => (
                <button
                  key={folder.id}
                  onClick={() => handleBulkMove(folder.id)}
                  disabled={currentFolder?.id === folder.id}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-left transition-all ${currentFolder?.id === folder.id
                    ? 'opacity-40 cursor-not-allowed bg-dark-500'
                    : 'hover:bg-dark-500 text-foreground'
                    }`}
                >
                  <Folder size={16} className="text-yellow-400 flex-shrink-0" />
                  <span className="truncate">{folder.file_name}</span>
                  {currentFolder?.id === folder.id && <span className="ml-auto text-xs text-gray-500">current</span>}
                </button>
              ))
            }
            {allFolders.filter(f => !selectedIds.has(f.id)).length === 0 && currentFolder !== null && (
              <p className="text-xs text-gray-500 text-center py-4">No other folders available</p>
            )}
          </div>
          <div className="flex justify-end pt-4">
            <button className="btn-secondary text-sm" onClick={() => setMoveModal(false)}>Cancel</button>
          </div>
        </Modal>
      )}

      {/* Share Links Modal */}
      {shareModal && (
        <ShareModal
          file={shareModal}
          sharingEnabled={sharingEnabled}
          onClose={() => setShareModal(null)}
          onFileUpdated={(updated) => {
            setFiles(prev => prev.map(f => f.id === updated.id ? updated : f))
            setShareModal(updated)
          }}
        />
      )}

      {/* File Analytics Modal */}
      {analyticsModalFile && (
        <FileAnalyticsModal
          file={analyticsModalFile}
          onClose={() => setAnalyticsModalFile(null)}
        />
      )}

      {/* In-App Media Player & Document Preview Modal */}
      {previewModalFile && (
        <MediaPreviewModal
          file={previewModalFile}
          onClose={() => setPreviewModalFile(null)}
        />
      )}

      {/* Create Folder Modal */}
      {folderCreateModal && (
        <Modal onClose={() => { setFolderCreateModal(false); setFolderName('') }}>
          <h3 className="font-semibold text-foreground mb-4 text-lg font-['Space_Grotesk']">Create New Folder</h3>
          <input
            type="text"
            placeholder="Folder name"
            className="input-field mb-4"
            value={folderName}
            onChange={e => setFolderName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleCreateFolder() }}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button
              className="btn-secondary text-sm"
              onClick={() => { setFolderCreateModal(false); setFolderName('') }}
            >
              Cancel
            </button>
            <button
              className="btn-primary text-sm"
              onClick={handleCreateFolder}
              disabled={!folderName.trim()}
            >
              Create
            </button>
          </div>
        </Modal>
      )}

      {/* Floating Queue Panel */}
      {uploadQueue.length > 0 && (
        <div className="fixed bottom-6 right-6 bg-dark-600 border border-dark-400 rounded-xl shadow-2xl p-4 max-w-sm w-full z-50 animate-scale-in">
          <div className="flex items-center justify-between gap-4 mb-3">
            <h4 className="text-sm font-semibold text-foreground">Upload Queue</h4>
            <span className="text-xs bg-primary-500/10 text-primary-400 px-2 py-0.5 rounded-full font-medium">
              {uploadQueue.length} {uploadQueue.length === 1 ? 'file' : 'files'} remaining
            </span>
          </div>
          <p className="text-xs text-gray-400 mb-3 leading-relaxed">
            Some files were queued because the concurrent upload size exceeds the {import.meta.env.VITE_PROXY_URL ? '250MB' : '100MB'} limit.
          </p>
          <div className="flex gap-2">
            <button
              onClick={handleUploadRemaining}
              disabled={uploading}
              className="btn-primary w-full text-xs py-2"
            >
              {uploading ? 'Uploading Batch...' : 'Upload Remaining Files'}
            </button>
            <button
              onClick={() => setUploadQueue([])}
              className="btn-secondary text-xs py-2 px-3 hover:text-red-400 transition-colors"
              title="Clear queue"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Version API Modal for APK files */}
      {versionApiModalFile && (
        <VersionApiModal
          file={versionApiModalFile}
          onClose={() => setVersionApiModalFile(null)}
          onFileUpdated={(updated) => {
            setFiles(prev => prev.map(f => f.id === updated.id ? updated : f))
            setVersionApiModalFile(updated)
          }}
        />
      )}

      {/* Global Processing Loader / Upload Progress Dialog */}
      {processingText && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-[9999] flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-dark-600 border border-dark-400/80 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl animate-scale-in text-center relative overflow-hidden">
            {uploading && (
              <button
                type="button"
                onClick={handleCancelUpload}
                className="absolute top-3.5 right-3.5 bg-dark-500 hover:bg-red-500/20 text-gray-400 hover:text-red-400 border border-dark-400 hover:border-red-500/30 rounded-full p-1.5 transition-all duration-200 shadow-lg cursor-pointer"
                title="Cancel Upload"
              >
                <X size={15} />
              </button>
            )}
            <div className="w-16 h-16 mx-auto flex items-center justify-center pt-1">
              <div className="w-12 h-12 border-4 border-primary-500 border-t-transparent rounded-full animate-spin" />
            </div>

            <div className="space-y-2.5 px-2 text-center">
              {uploadInfo ? (
                <>
                  <p className="text-primary-400 text-xs font-bold uppercase tracking-wider">
                    Uploading file {uploadInfo.current} of {uploadInfo.total}
                  </p>
                  <p className="text-foreground text-sm font-semibold tracking-wide break-words max-h-16 overflow-hidden line-clamp-2 px-1" title={uploadInfo.fileName}>
                    {uploadInfo.fileName}
                  </p>
                  <div className="pt-2 space-y-1.5">
                    <div className="w-full bg-dark-500 h-2 rounded-full overflow-hidden border border-dark-400/50">
                      <div
                        className="bg-gradient-to-r from-primary-500 to-indigo-500 h-full rounded-full transition-all duration-150"
                        style={{ width: `${uploadProgress ?? 0}%` }}
                      />
                    </div>
                    <div className="flex justify-between items-center text-xs text-gray-400 px-0.5 font-medium">
                      <span>Progress</span>
                      {uploadSpeed ? (
                        <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                          ⚡ {uploadSpeed}
                        </span>
                      ) : (
                        <span className="text-[11px] text-gray-500">Calculating speed...</span>
                      )}
                      <span className="text-xs font-bold text-primary-400">{uploadProgress ?? 0}%</span>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-foreground text-sm font-semibold tracking-wide break-words leading-relaxed">
                  {processingText}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Duplicate File Check Modal */}
      {duplicatePrompt && (
        <Modal onClose={() => setDuplicatePrompt(null)}>
          <div className="space-y-4">
            <h3 className="font-semibold text-foreground text-lg">Duplicate File Detected</h3>
            <p className="text-sm text-muted-foreground">
              <strong className="text-foreground">{duplicatePrompt.file.name}</strong> already exists in this folder (currently <span className="font-mono text-xs">v{duplicatePrompt.existingFile.current_version_num || 1}</span>). How would you like to proceed?
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <button
                onClick={async () => {
                  const { file: newF, existingFile, remainingFiles } = duplicatePrompt
                  setDuplicatePrompt(null)
                  await uploadAsNewVersion(existingFile, newF)
                  if (remainingFiles?.length > 0) await processFiles(remainingFiles)
                }}
                className="btn-primary text-sm w-full justify-center"
              >
                Upload as New Version (v{(duplicatePrompt.existingFile.current_version_num || 1) + 1})
              </button>
              <button
                onClick={async () => {
                  const { file: newF, remainingFiles } = duplicatePrompt
                  setDuplicatePrompt(null)
                  await processFiles([newF], true)
                  if (remainingFiles?.length > 0) await processFiles(remainingFiles)
                }}
                className="btn-secondary text-sm w-full justify-center"
              >
                Keep Both (Upload Copy)
              </button>
              <button
                onClick={async () => {
                  const { remainingFiles } = duplicatePrompt
                  setDuplicatePrompt(null)
                  if (remainingFiles?.length > 0) await processFiles(remainingFiles)
                }}
                className="px-4 py-2 rounded-xl text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                Skip File
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Set Tag / Label Modal */}
      {tagModalFile && (
        <Modal onClose={() => setTagModalFile(null)}>
          <div className="space-y-4">
            <div>
              <h3 className="font-semibold text-foreground text-base">Set File Label</h3>
              <p className="text-xs text-muted-foreground truncate mt-0.5">{tagModalFile.file_name}</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {Object.keys(FILE_TAGS).map(tagName => {
                const active = tagModalFile.file_tag === tagName
                return (
                  <button
                    key={tagName}
                    onClick={() => updateFileTag(tagModalFile, tagName)}
                    className={`px-3 py-2.5 rounded-xl text-sm font-medium border flex items-center justify-between transition-all ${
                      active ? FILE_TAGS[tagName] + ' ring-2 ring-primary/30' : 'bg-muted/40 border-border text-foreground hover:bg-muted'
                    }`}
                  >
                    <span>{tagName}</span>
                    {active && <span className="text-[10px] font-bold">ACTIVE</span>}
                  </button>
                )
              })}
            </div>
            {tagModalFile.file_tag && (
              <button
                onClick={() => updateFileTag(tagModalFile, tagModalFile.file_tag)}
                className="w-full py-2 rounded-xl text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors"
              >
                Clear Label
              </button>
            )}
          </div>
        </Modal>
      )}
      {/* File Actions Hub Modal (for Grid & Mobile) */}
      {actionSheetFile && (
        <Modal onClose={() => setActionSheetFile(null)}>
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-border">
              <div className="min-w-0">
                <h3 className="font-semibold text-foreground text-base truncate">{actionSheetFile.file_name}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {actionSheetFile.is_folder
                    ? 'Folder'
                    : `${formatFileSize(actionSheetFile.file_size || 0)} • v${actionSheetFile.current_version_num || 1}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActionSheetFile(null)}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-1">
              <button
                onClick={() => {
                  const target = actionSheetFile
                  setActionSheetFile(null)
                  setShareModal(target)
                }}
                className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors"
              >
                <Share2 size={16} className="text-primary" />
                Share &amp; Security Links
              </button>

              {!actionSheetFile.is_folder && (
                <button
                  onClick={() => {
                    const target = actionSheetFile
                    setActionSheetFile(null)
                    if (onViewVersions) onViewVersions(target.id)
                    else navigate(`/dashboard/files/${target.id}/versions`)
                  }}
                  className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors"
                >
                  <History size={16} className="text-indigo-400" />
                  Manage Versions
                </button>
              )}

              {isApkFile(actionSheetFile) && (
                <button
                  onClick={() => {
                    const target = actionSheetFile
                    setActionSheetFile(null)
                    handleOpenVersionApi(target)
                  }}
                  className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold text-emerald-500 hover:bg-emerald-500/10 transition-colors"
                >
                  <Code2 size={16} />
                  Get Version API
                </button>
              )}

              {!actionSheetFile.is_folder && (
                <button
                  onClick={() => {
                    const target = actionSheetFile
                    setActionSheetFile(null)
                    setPreviewModalFile(target)
                  }}
                  className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors"
                >
                  <Eye size={16} className="text-indigo-400" />
                  Preview File
                </button>
              )}

              {!actionSheetFile.is_folder && (
                <button
                  onClick={() => {
                    const target = actionSheetFile
                    setActionSheetFile(null)
                    setAnalyticsModalFile(target)
                  }}
                  className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors"
                >
                  <BarChart2 size={16} className="text-emerald-400" />
                  View Analytics
                </button>
              )}

              <button
                onClick={() => {
                  const target = actionSheetFile
                  setActionSheetFile(null)
                  setTagModalFile(target)
                }}
                className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors"
              >
                <Tag size={16} className="text-sky-400" />
                Set Label / Tag
              </button>

              <button
                onClick={() => {
                  const target = actionSheetFile
                  setActionSheetFile(null)
                  setRenameModal(target)
                  setNewName(target.file_name.replace(/\.[^/.]+$/, ''))
                }}
                className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors"
              >
                <Pencil size={16} className="text-muted-foreground" />
                Rename
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* File Info Modal */}
      {infoModalFile && (
        <Modal onClose={() => setInfoModalFile(null)}>
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-border">
              <div className="min-w-0">
                <h3 className="font-semibold text-foreground text-base truncate">{infoModalFile.file_name}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {infoModalFile.is_folder ? 'Folder' : (infoModalFile.mime_type || getExtension(infoModalFile.file_name))}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInfoModalFile(null)}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-muted/50 border border-border">
                <p className="text-muted-foreground">File Size</p>
                <p className="font-semibold text-foreground mt-0.5">
                  {infoModalFile.is_folder ? '—' : formatFileSize(infoModalFile.file_size || 0)}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-muted/50 border border-border">
                <p className="text-muted-foreground">Current Version</p>
                <p className="font-semibold text-foreground mt-0.5">
                  {infoModalFile.is_folder ? '—' : `v${infoModalFile.current_version_num || 1}`}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-muted/50 border border-border">
                <p className="text-muted-foreground">Created Date</p>
                <p className="font-semibold text-foreground mt-0.5">{formatDate(infoModalFile.created_at)}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-muted/50 border border-border">
                <p className="text-muted-foreground">Modified Date</p>
                <p className="font-semibold text-foreground mt-0.5">
                  {infoModalFile.modified_at ? formatDate(infoModalFile.modified_at) : '—'}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-muted/50 border border-border">
                <p className="text-muted-foreground">Status</p>
                <p className="font-semibold text-foreground capitalize mt-0.5">{infoModalFile.sharing_status || 'private'}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-muted/50 border border-border">
                <p className="text-muted-foreground">Downloads</p>
                <p className="font-semibold text-foreground mt-0.5">{infoModalFile.download_count || 0}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-muted/50 border border-border">
                <p className="text-muted-foreground">Label / Tag</p>
                <p className="font-semibold text-foreground mt-0.5">{infoModalFile.file_tag || 'None'}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-muted/50 border border-border">
                <p className="text-muted-foreground">Storage</p>
                <p className="font-semibold text-foreground uppercase mt-0.5">{infoModalFile.storage_provider || 'B2 / R2'}</p>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function Modal({ children, onClose }) {
  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-dark-600 rounded-xl shadow-xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
        {children}
      </div>
    </div>
  )
}
