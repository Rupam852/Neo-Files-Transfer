import express from 'express'
import cors from 'cors'
import { createClient } from '@supabase/supabase-js'
import archiver from 'archiver'
import { Readable } from 'stream'
import https from 'https'
import WebSocket from 'ws'
import {
  pickStorageNodeForUpload,
  getStorageNodeById,
  testStorageNodeConnection,
  buildB2ObjectKey,
  uploadToB2,
  getB2ObjectStream,
  getB2SignedDownloadUrl,
  deleteB2Object,
  encryptAppKey,
  normalizeEndpoint,
  inferRegion,
} from './b2.js'

// Ensure WebSocket is polyfilled globally for Node.js < 22 / Supabase Realtime
if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket
}

const getSupabaseAdmin = () => {
  const supabaseUrl = process.env.SUPABASE_URL
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error('Supabase environment variables are missing on the proxy server.')
  }
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    },
    realtime: {
      transport: WebSocket
    }
  })
}

const keepAliveAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 100,
  maxFreeSockets: 10,
  timeout: 60000 // 60s inactivity timeout
})

const destroyStream = (stream) => {
  if (stream) {
    if (typeof stream.destroy === 'function') {
      stream.destroy()
    } else if (typeof stream.resume === 'function') {
      stream.resume()
    }
  }
}

const parseUserAgent = (ua = '') => {
  let deviceType = 'Desktop'
  if (/mobile|android|iphone|ipad|ipod/i.test(ua)) {
    deviceType = 'Mobile'
  } else if (/tablet|ipad/i.test(ua)) {
    deviceType = 'Tablet'
  }

  let browser = 'Browser'
  if (/chrome|crios/i.test(ua) && !/edg|edge/i.test(ua)) browser = 'Chrome'
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox'
  else if (/safari/i.test(ua) && !/chrome/i.test(ua)) browser = 'Safari'
  else if (/edg|edge/i.test(ua)) browser = 'Edge'
  else if (/opera|opr/i.test(ua)) browser = 'Opera'

  let os = 'OS'
  if (/windows/i.test(ua)) os = 'Windows'
  else if (/android/i.test(ua)) os = 'Android'
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS'
  else if (/macintosh|mac os x/i.test(ua)) os = 'macOS'
  else if (/linux/i.test(ua)) os = 'Linux'

  return { deviceType, browser, os }
}

const getMimeType = (fileName = '', existingMime = null) => {
  if (existingMime && existingMime !== 'application/octet-stream') return existingMime
  const ext = (fileName || '').split('.').pop().toLowerCase()
  const map = {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
    ico: 'image/x-icon',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mkv: 'video/x-matroska',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    flac: 'audio/flac',
    txt: 'text/plain; charset=utf-8',
    json: 'application/json; charset=utf-8',
    js: 'application/javascript; charset=utf-8',
    jsx: 'text/plain; charset=utf-8',
    ts: 'text/plain; charset=utf-8',
    tsx: 'text/plain; charset=utf-8',
    html: 'text/html; charset=utf-8',
    css: 'text/css; charset=utf-8',
    md: 'text/markdown; charset=utf-8',
    log: 'text/plain; charset=utf-8',
    dart: 'text/plain; charset=utf-8',
    py: 'text/plain; charset=utf-8',
    sql: 'text/plain; charset=utf-8',
    xml: 'application/xml; charset=utf-8',
    yaml: 'text/plain; charset=utf-8',
    yml: 'text/plain; charset=utf-8',
    zip: 'application/zip',
    apk: 'application/vnd.android.package-archive'
  }
  return map[ext] || existingMime || 'application/octet-stream'
}

const appendStreamToArchive = (archiveInstance, source, name) => {
  return new Promise((resolve, reject) => {
    let settled = false

    const cleanup = () => {
      settled = true
      archiveInstance.removeListener('entry', onEntry)
      archiveInstance.removeListener('error', onError)
      if (source && typeof source.removeListener === 'function') {
        source.removeListener('error', onSourceError)
      }
    }

    const onEntry = (entry) => {
      if (!settled) {
        cleanup()
        resolve()
      }
    }

    const onError = (err) => {
      if (!settled) {
        cleanup()
        reject(err)
      }
    }

    const onSourceError = (err) => {
      if (!settled) {
        cleanup()
        reject(err)
      }
    }

    if (source && typeof source.on === 'function') {
      source.on('error', onSourceError)
    }

    archiveInstance.on('entry', onEntry)
    archiveInstance.on('error', onError)

    try {
      archiveInstance.append(source, { name })
    } catch (err) {
      cleanup()
      reject(err)
    }
  })
}

const app = express()
app.set('json spaces', 2)
const PORT = process.env.PORT || 3001

// Setup CORS
app.use(cors({
  origin: '*',
  exposedHeaders: ['content-length', 'content-disposition']
}))

// Simple health check
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'neo-transfer-proxy' })
})

// Endpoint to refresh and return the Google access token to the frontend
app.get('/refresh-token', async (req, res) => {
  return res.status(410).json({ error: 'Google Drive integration has been removed.' })
})

async function sendDownloadWebhookNotification(file, meta = {}) {
  try {
    if (!file?.user_id) return
    const { data: owner } = await supabaseAdmin
      .from('user_profiles')
      .select('notify_on_download, download_webhook_url, telegram_bot_token, telegram_chat_id')
      .eq('id', file.user_id)
      .maybeSingle()

    if (!owner?.notify_on_download) return
    const deviceLine = [meta.deviceType, meta.os, meta.browser].filter(Boolean).join(' • ')
    const text = `📥 **File Downloaded:** ${file.file_name}${deviceLine ? `\n📱 ${deviceLine}` : ''}`

    if (owner.download_webhook_url) {
      await fetch(owner.download_webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text }),
      }).catch(() => {})
    }

    if (owner.telegram_bot_token && owner.telegram_chat_id) {
      await fetch(`https://api.telegram.org/bot${owner.telegram_bot_token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: owner.telegram_chat_id,
          text: `📥 File Downloaded: ${file.file_name}${deviceLine ? `\n📱 ${deviceLine}` : ''}`,
        }),
      }).catch(() => {})
    }
  } catch {
    // Non-blocking notification
  }
}

// Main download endpoint
app.get('/download-file', async (req, res) => {
  const hash = req.query.hash
  const fileId = req.query.file_id
  const isPreview = req.query.preview === 'true'
  const isStream = req.query.stream === 'true'
  const skipIncrement = req.query.skip_increment === 'true' || isPreview
  const pin = req.query.pin || req.headers['x-share-pin']

  if (!hash && !fileId) {
    return res.status(400).json({ error: 'File Hash or File ID Required' })
  }

  try {
    const supabaseAdmin = getSupabaseAdmin()

    let file = null
    let customLink = null

    // 0. Direct lookup by file_id (for in-app owner media preview)
    if (fileId) {
      const { data: fileById } = await supabaseAdmin
        .from('shared_files')
        .select('id, file_name, mime_type, sharing_status, current_version_num, storage_provider, storage_node_id, b2_object_key, is_folder, user_id, file_size')
        .eq('id', fileId)
        .maybeSingle()

      if (fileById) {
        file = fileById
      }
    }

    if (!file && hash) {
      // 1. Check standard shared_files (Permanent main link - 100% untouched)
      const { data: standardFile } = await supabaseAdmin
        .from('shared_files')
        .select('id, file_name, mime_type, sharing_status, current_version_num, storage_provider, storage_node_id, b2_object_key, is_folder, user_id, file_size')
        .eq('unique_share_hash', hash)
        .maybeSingle()

      if (standardFile) {
        file = standardFile
      } else {
        // 2. Check custom protected share links
        const { data: linkRecord } = await supabaseAdmin
          .from('custom_share_links')
          .select('*')
          .eq('custom_share_hash', hash)
          .maybeSingle()

        if (linkRecord) {
          if (linkRecord.expires_at && new Date(linkRecord.expires_at) < new Date()) {
            return res.status(410).json({ error: 'This share link has expired and is no longer accessible.' })
          }
          if (linkRecord.max_downloads && linkRecord.download_count >= linkRecord.max_downloads) {
            return res.status(410).json({ error: 'This share link has reached its maximum allowed downloads.' })
          }
          if (linkRecord.pin_code && linkRecord.pin_code.trim() !== (pin || '').trim()) {
            return res.status(401).json({ error: 'PIN protection required to download this file.', requires_pin: true })
          }

          customLink = linkRecord

          const { data: linkedFile } = await supabaseAdmin
            .from('shared_files')
            .select('id, file_name, mime_type, sharing_status, current_version_num, storage_provider, storage_node_id, b2_object_key, is_folder, user_id, file_size')
            .eq('id', linkRecord.file_id)
            .maybeSingle()

          if (linkedFile) {
            file = linkedFile
          }
        }
      }
    }

    if (!file) {
      return res.status(404).json({ error: 'The requested file does not exist or has been removed.' })
    }

    // 2. Check sharing status (allow if owner preview mode or custom link)
    if (!isPreview && !customLink && file.sharing_status === 'private') {
      return res.status(403).json({ error: 'This file is private and cannot be downloaded.' })
    }

    // 2b. Block share-link downloads if owner account is paused by admin
    if (file.user_id) {
      const { data: ownerProf } = await supabaseAdmin
        .from('user_profiles')
        .select('email')
        .eq('id', file.user_id)
        .maybeSingle()
      if (ownerProf?.email) {
        const { data: ownerApproval } = await supabaseAdmin
          .from('approved_users')
          .select('is_paused')
          .eq('email', ownerProf.email.toLowerCase())
          .maybeSingle()
        if (ownerApproval?.is_paused) {
          return res.status(403).json({ error: 'This file is unavailable because the owner account is currently paused.' })
        }
      }
    }

    // 3. Check system setting for downloads
    const { data: downloadSetting } = await supabaseAdmin
      .from('system_settings')
      .select('value')
      .eq('key', 'downloads_enabled')
      .maybeSingle()

    if (downloadSetting && downloadSetting.value === false) {
      return res.status(503).json({ error: 'Downloads are currently disabled by the administrator.' })
    }

    // 4. Resolve latest version storage target (B2 or Google Drive)
    const { data: latestVersion } = await supabaseAdmin
      .from('file_versions')
      .select('storage_provider, storage_node_id, b2_object_key')
      .eq('file_id', file.id)
      .order('version_number', { ascending: false })
      .limit(1)
      .maybeSingle()

    const activeProvider = latestVersion?.storage_provider || file.storage_provider || 'b2'
    const activeNodeId = latestVersion?.storage_node_id || file.storage_node_id
    const activeB2Key = latestVersion?.b2_object_key || file.b2_object_key

    // --- CASE B2: STREAM SINGLE FILE FROM BACKBLAZE B2 (S3) ---
    if (!file.is_folder && activeProvider === 'b2' && activeNodeId && activeB2Key) {
      const node = await getStorageNodeById(supabaseAdmin, activeNodeId)
      if (!node) {
        return res.status(404).json({ error: 'Storage node for this file was not found.' })
      }

      const clientRange = req.headers.range || null
      const b2Res = await getB2ObjectStream(node, activeB2Key, clientRange)

      if (b2Res.ContentRange) {
        res.status(206)
        res.setHeader('Content-Range', b2Res.ContentRange)
      } else {
        res.status(200)
      }

      const isInline = isPreview || isStream || req.query.inline === 'true'
      const contentType = getMimeType(file.file_name, file.mime_type || b2Res.ContentType)
      res.setHeader('Content-Type', contentType)
      const dispositionType = isInline ? 'inline' : 'attachment'
      res.setHeader('Content-Disposition', `${dispositionType}; filename="${encodeURIComponent(file.file_name)}"; filename*=UTF-8''${encodeURIComponent(file.file_name)}`)
      res.setHeader('Cache-Control', isInline ? 'public, max-age=3600' : 'no-cache, no-store, must-revalidate')
      res.setHeader('Accept-Ranges', 'bytes')
      res.setHeader('X-Storage-Provider', 'b2')

      if (b2Res.ContentLength != null) {
        res.setHeader('Content-Length', b2Res.ContentLength)
      } else if (file.file_size && !b2Res.ContentRange) {
        res.setHeader('Content-Length', file.file_size)
      }

      const isStartOfStream = !clientRange || clientRange.startsWith('bytes=0-')
      if (!skipIncrement && !isPreview && (!b2Res.ContentRange || isStartOfStream)) {
        (async () => {
          try {
            await supabaseAdmin.rpc('increment_download_count', { file_id: file.id })
            if (customLink) {
              await supabaseAdmin.rpc('increment_custom_share_download_count', { link_id: customLink.id })
              if (customLink.is_one_time) {
                await supabaseAdmin
                  .from('custom_share_links')
                  .update({ expires_at: new Date().toISOString(), is_active: false })
                  .eq('id', customLink.id)
              }
            }
            const { deviceType, browser, os } = parseUserAgent(req.headers['user-agent'] || '')
            await supabaseAdmin.from('file_download_logs').insert({
              file_id: file.id,
              owner_id: file.user_id,
              custom_link_id: customLink ? customLink.id : null,
              device_type: deviceType,
              browser,
              os,
            })
            await sendDownloadWebhookNotification(file, { deviceType, browser, os })
          } catch (err) {
            if (!err.message?.includes('aborted')) {
              console.error('Failed to log B2 download analytics:', err)
            }
          }
        })()
      }

      res.on('close', () => destroyStream(b2Res.Body))
      b2Res.Body.pipe(res)
      return
    }

    if (!file.is_folder) {
      return res.status(404).json({ error: 'File is not stored on Backblaze B2.' })
    }

    // --- CASE A: DOWNLOAD DIRECTORY (COMPRESS & STREAM ZIP ON-THE-FLY) ---
    if (file.is_folder) {
      const { data: allFiles, error: allFilesError } = await supabaseAdmin
        .from('shared_files')
        .select('id, file_name, is_folder, storage_provider, storage_node_id, b2_object_key, mime_type, parent_folder_id')
        .eq('user_id', file.user_id)
        .is('deleted_at', null)

      if (allFilesError || !allFiles) {
        throw new Error('Failed to load folder contents metadata.')
      }

      const filesToZip = []

      const buildTree = (folderId, currentPath) => {
        const children = allFiles.filter(f => f.parent_folder_id === folderId)
        for (const child of children) {
          const relativePath = currentPath ? `${currentPath}/${child.file_name}` : child.file_name
          if (child.is_folder) {
            filesToZip.push({
              relativePath: relativePath,
              is_folder: true,
              file_name: child.file_name
            })
            buildTree(child.id, relativePath)
          } else {
            filesToZip.push({
              storage_provider: child.storage_provider || 'b2',
              storage_node_id: child.storage_node_id || null,
              b2_object_key: child.b2_object_key || null,
              relativePath: relativePath,
              is_folder: false,
              file_name: child.file_name
            })
          }
        }
      }

      buildTree(file.id, file.file_name)

      // Add root folder to ensure directory structure is created even if empty
      filesToZip.push({
        relativePath: file.file_name,
        is_folder: true,
        file_name: file.file_name
      })

      // Set headers for ZIP stream
      res.setHeader('Content-Type', 'application/zip')
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(file.file_name)}.zip"; filename*=UTF-8''${encodeURIComponent(file.file_name)}.zip`)
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')

      const archive = archiver('zip', { zlib: { level: 5 } })
      let aborted = false

      const streamPromises = []
      const concurrency = 4
      const activePromises = []

      for (let i = 0; i < filesToZip.length; i++) {
        const item = filesToZip[i]
        if (item.is_folder) {
          streamPromises.push(Promise.resolve({ is_folder: true, stream: null, item }))
          continue
        }

        const task = async () => {
          try {
            if (item.storage_node_id && item.b2_object_key) {
              const node = await getStorageNodeById(supabaseAdmin, item.storage_node_id)
              if (!node) throw new Error('Missing storage node for folder item')
              const b2Res = await getB2ObjectStream(node, item.b2_object_key)
              return { is_folder: false, stream: b2Res.Body, item }
            }
            throw new Error('Folder item has no B2/R2 storage target.')
          } catch (err) {
            console.error(`Error pre-fetching stream for ${item.file_name}:`, err)
            return { is_folder: false, stream: null, item, error: err }
          }
        }

        const promiseWrapper = (async () => {
          while (activePromises.length >= concurrency) {
            await Promise.race(activePromises)
          }
          const p = task()
          activePromises.push(p)
          const clean = () => {
            const index = activePromises.indexOf(p)
            if (index > -1) activePromises.splice(index, 1)
          }
          p.then(clean, clean)
          return p
        })()

        streamPromises.push(promiseWrapper)
      }

      res.on('close', () => {
        console.log('Client aborted connection. Destroying ZIP archive stream.')
        aborted = true
        archive.destroy()
        // Clean up all pre-fetched streams
        for (const p of streamPromises) {
          p.then((resolved) => {
            if (resolved && resolved.stream) {
              destroyStream(resolved.stream)
            }
          }).catch(() => {})
        }
      })

      archive.on('error', (err) => {
        console.error('Archiver error:', err)
        aborted = true
        archive.destroy()
        if (!res.headersSent) {
          res.status(500).end('ZIP compilation aborted due to an internal error.')
        }
      })

      // Pipe archive stream directly to response
      archive.pipe(res)

      // Process and append files one by one (fully streamed)
      for (let i = 0; i < filesToZip.length; i++) {
        const item = filesToZip[i]
        if (aborted) {
          console.log('ZIP creation aborted before processing:', item.relativePath)
          break
        }

        if (item.is_folder) {
          try {
            await appendStreamToArchive(archive, '', item.relativePath + '/')
          } catch (folderErr) {
            console.error(`Error appending folder ${item.relativePath}:`, folderErr)
            aborted = true
            archive.destroy()
            break
          }
          continue
        }

        let fileResponse = null
        try {
          const resolved = await streamPromises[i]
          fileResponse = resolved?.stream

          if (aborted) {
            destroyStream(fileResponse)
            break
          }

          if (fileResponse && fileResponse.statusCode === 200) {
            await appendStreamToArchive(archive, fileResponse, item.relativePath)
          } else {
            console.error(`Failed to fetch file ${item.file_name} from Drive during folder compilation. Status: ${fileResponse?.statusCode}`)
            destroyStream(fileResponse)
          }
        } catch (itemErr) {
          console.error(`Error processing file ${item.file_name} for ZIP:`, itemErr)
          destroyStream(fileResponse)
          aborted = true
          archive.destroy()
          break
        }
      }

      if (!aborted && !skipIncrement) {
        // Increment download count and log folder download in database asynchronously
        (async () => {
          try {
            await supabaseAdmin.rpc('increment_download_count', { file_id: file.id })
            const { deviceType, browser, os } = parseUserAgent(req.headers['user-agent'] || '')
            await supabaseAdmin.from('file_download_logs').insert({
              file_id: file.id,
              owner_id: file.user_id,
              custom_link_id: customLink ? customLink.id : null,
              device_type: deviceType,
              browser: browser,
              os: os,
            })
          } catch (err) {
            console.error('Failed to log folder download analytics:', err)
          }
        })()
      }
      
      if (!aborted) {
        // Finalize the archive stream
        archive.finalize()
      }
      return
    }

    return res.status(404).json({ error: 'File is not stored on S3 storage (Backblaze B2 / Cloudflare R2).' })

  } catch (error) {
    console.error('Download Proxy Error:', error)
    if (!res.headersSent) {
      res.status(500).json({ error: error.message || 'An unexpected proxy server error occurred.' })
    }
  }
})

// Direct download endpoint for mobile clients (authenticated)
app.get('/download/direct/:driveFileId', async (req, res) => {
  return res.status(410).json({ error: 'Google Drive has been replaced by Backblaze B2 / Cloudflare R2. Use /download-file?file_id=... instead.' })
})

// Public Version API Endpoint for APK files (In-App Updater System)
app.get(['/api/version/:key', '/api/version'], async (req, res) => {
  const versionApiKey = req.params.key || req.query.key || req.query.version_api_key

  if (!versionApiKey) {
    return res.status(400).json({ status: 'error', error: 'Version API Key Required' })
  }

  try {
    const supabaseAdmin = getSupabaseAdmin()

    // Query file by version_api_key
    const { data: file, error: fileError } = await supabaseAdmin
      .from('shared_files')
      .select('id, file_name, mime_type, apk_version, apk_description, version_api_key, unique_share_hash, sharing_status, file_size, created_at, modified_at')
      .eq('version_api_key', versionApiKey)
      .maybeSingle()

    if (fileError || !file) {
      return res.status(404).json({ status: 'error', error: 'APK Version API key not found or file removed.' })
    }

    let shareHash = file.unique_share_hash
    if (!shareHash) {
      shareHash = Date.now().toString(36) + Math.random().toString(36).substring(2, 8) + file.id.substring(0, 6)
      await supabaseAdmin
        .from('shared_files')
        .update({ unique_share_hash: shareHash, sharing_status: 'public' })
        .eq('id', file.id)
    }

    // Use high-speed Cloudflare Edge Worker for direct APK download
    const cfWorkerUrl = process.env.CF_WORKER_URL || process.env.VITE_CF_WORKER_URL || 'https://download.neofilestransfer.site'
    const cleanWorker = cfWorkerUrl.endsWith('/') ? cfWorkerUrl.slice(0, -1) : cfWorkerUrl
    const downloadUrl = `${cleanWorker}?hash=${shareHash}`
    const appUrl = (process.env.VITE_APP_URL || process.env.APP_URL || 'https://neofilestransfer.site').replace(/\/$/, '')
    const webUrl = `${appUrl}/download/${shareHash}`

    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')

    return res.status(200).json({
      status: 'success',
      version: file.apk_version || 'v1.0.1',
      description: file.apk_description || '',
      file_name: file.file_name,
      file_size: file.file_size || 0,
      download_url: downloadUrl,
      web_url: webUrl,
      sharing_status: file.sharing_status,
      created_at: file.created_at,
      updated_at: file.modified_at || file.created_at
    })
  } catch (error) {
    console.error('Version API Proxy Error:', error)
    return res.status(500).json({ status: 'error', error: error.message || 'Internal Proxy Error' })
  }
})



// Auto-register any authenticated user into approved_users (instant open signup, no SMTP/approval gate)
app.post('/auth/ensure-user', express.json(), async (req, res) => {
  try {
    const supabaseAdmin = getSupabaseAdmin()
    const user = await getAuthenticatedUser(req, supabaseAdmin)
    const email = (user.email || '').trim().toLowerCase()
    if (!email) {
      return res.status(400).json({ error: 'Authenticated user has no email address.' })
    }

    const { data: existing } = await supabaseAdmin
      .from('approved_users')
      .select('id, is_paused')
      .eq('email', email)
      .maybeSingle()

    if (existing) {
      return res.status(200).json({
        approved: true,
        is_paused: Boolean(existing.is_paused),
        newly_created: false,
      })
    }

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from('approved_users')
      .insert({
        email,
        is_paused: false,
        approved_at: new Date().toISOString(),
        approved_by: null,
      })
      .select('id, is_paused')
      .single()

    if (insertErr) {
      // Handle race condition if another concurrent request inserted first
      const { data: retryRow } = await supabaseAdmin
        .from('approved_users')
        .select('id, is_paused')
        .eq('email', email)
        .maybeSingle()
      if (retryRow) {
        return res.status(200).json({
          approved: true,
          is_paused: Boolean(retryRow.is_paused),
          newly_created: false,
        })
      }
      throw insertErr
    }

    // Clean up any legacy pending_registrations row for this email
    await supabaseAdmin.from('pending_registrations').delete().eq('email', email)

    return res.status(200).json({
      approved: true,
      is_paused: Boolean(inserted?.is_paused),
      newly_created: true,
    })
  } catch (error) {
    console.error('Auto-register ensure-user error:', error)
    return res.status(error.statusCode || 500).json({ error: error.message || 'Failed to register user' })
  }
})

// Super Admin: Permanently delete a user account (auth.users + profile + files metadata + storage nodes)
app.delete('/admin/users', express.json(), async (req, res) => {
  try {
    const supabaseAdmin = getSupabaseAdmin()
    const caller = await getAuthenticatedUser(req, supabaseAdmin)
    const callerEmail = (caller.email || '').trim().toLowerCase()

    const { data: callerAdmin } = await supabaseAdmin
      .from('admins')
      .select('role')
      .eq('email', callerEmail)
      .maybeSingle()

    if (callerAdmin?.role !== 'super_admin') {
      return res.status(403).json({ error: 'Only the Super Administrator can delete user accounts.' })
    }

    const targetEmail = (req.body?.email || req.query?.email || '').trim().toLowerCase()
    if (!targetEmail) {
      return res.status(400).json({ error: 'Target user email is required.' })
    }

    if (targetEmail === callerEmail) {
      return res.status(400).json({ error: 'You cannot delete your own account.' })
    }

    const { data: targetIsAdmin } = await supabaseAdmin
      .from('admins')
      .select('id')
      .eq('email', targetEmail)
      .maybeSingle()

    if (targetIsAdmin) {
      return res.status(403).json({ error: 'Cannot delete an administrator account. Revoke admin access first.' })
    }

    // Find user_id from user_profiles (or auth.users)
    const { data: targetProfile } = await supabaseAdmin
      .from('user_profiles')
      .select('id')
      .eq('email', targetEmail)
      .maybeSingle()

    let targetUserId = targetProfile?.id || null
    if (!targetUserId) {
      const { data: authList } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 })
      const matched = authList?.users?.find(u => (u.email || '').toLowerCase() === targetEmail)
      if (matched) targetUserId = matched.id
    }

    if (targetUserId) {
      const { data: userFiles } = await supabaseAdmin
        .from('shared_files')
        .select('id')
        .eq('user_id', targetUserId)

      const fileIds = (userFiles || []).map(f => f.id)

      // Batch 1: Child tables in parallel
      const batch1 = [
        supabaseAdmin.from('file_download_logs').delete().eq('owner_id', targetUserId),
        supabaseAdmin.from('activity_logs').delete().eq('user_id', targetUserId),
        supabaseAdmin.from('user_fcm_tokens').delete().eq('user_id', targetUserId),
        supabaseAdmin.from('notifications').delete().eq('user_id', targetUserId),
      ]
      if (fileIds.length > 0) {
        batch1.push(
          supabaseAdmin.from('file_versions').delete().in('file_id', fileIds),
          supabaseAdmin.from('custom_share_links').delete().in('file_id', fileIds),
          supabaseAdmin.from('file_download_logs').delete().in('file_id', fileIds),
        )
      }
      await Promise.all(batch1)

      // Batch 2: Files, storage nodes, and approval rows in parallel
      await Promise.all([
        supabaseAdmin.from('shared_files').delete().eq('user_id', targetUserId),
        supabaseAdmin.from('storage_nodes').delete().eq('owner_user_id', targetUserId),
        supabaseAdmin.from('approved_users').delete().eq('email', targetEmail),
        supabaseAdmin.from('pending_registrations').delete().eq('email', targetEmail),
      ])

      // Batch 3: Profile and auth user in parallel
      await Promise.all([
        supabaseAdmin.from('user_profiles').delete().eq('id', targetUserId),
        supabaseAdmin.auth.admin.deleteUser(targetUserId).catch(err =>
          console.warn('auth.admin.deleteUser warning:', err?.message)
        ),
      ])
    } else {
      await Promise.all([
        supabaseAdmin.from('approved_users').delete().eq('email', targetEmail),
        supabaseAdmin.from('pending_registrations').delete().eq('email', targetEmail),
      ])
    }

    // Non-blocking audit log
    supabaseAdmin.from('admin_activity_logs').insert({
      admin_id: caller.id,
      action: 'user_deleted',
      details: `Permanently deleted user account: ${targetEmail}`,
    }).then(() => {}).catch(() => {})

    return res.status(200).json({ success: true, message: `User ${targetEmail} permanently deleted.` })
  } catch (error) {
    console.error('Delete user error:', error)
    return res.status(error.statusCode || 500).json({ error: error.message || 'Failed to delete user account' })
  }
})

// Admin: Fetch global storage nodes, user emails, and public share links for moderation & filters
app.get('/admin/overview', async (req, res) => {
  try {
    const supabaseAdmin = getSupabaseAdmin()
    const caller = await getAuthenticatedUser(req, supabaseAdmin)
    const callerEmail = (caller.email || '').trim().toLowerCase()

    const { data: callerAdmin } = await supabaseAdmin
      .from('admins')
      .select('role')
      .eq('email', callerEmail)
      .maybeSingle()

    if (!callerAdmin) {
      return res.status(403).json({ error: 'Administrator access required.' })
    }

    const [nodesRes, profilesRes, publicFilesRes] = await Promise.all([
      supabaseAdmin
        .from('storage_nodes')
        .select('id, owner_user_id, endpoint, bucket_name, used_bytes, max_bytes, is_active')
        .eq('is_active', true),
      supabaseAdmin
        .from('user_profiles')
        .select('id, email'),
      supabaseAdmin
        .from('shared_files')
        .select('id, user_id, file_name, file_size, unique_share_hash, sharing_status, download_count, is_folder, created_at')
        .is('deleted_at', null)
        .eq('sharing_status', 'public')
        .not('unique_share_hash', 'is', null)
        .order('download_count', { ascending: false })
        .limit(200),
    ])

    return res.status(200).json({
      storage_nodes: nodesRes.data || [],
      profiles: profilesRes.data || [],
      public_links: publicFilesRes.data || [],
    })
  } catch (error) {
    console.error('Admin overview error:', error)
    return res.status(error.statusCode || 500).json({ error: error.message || 'Failed to load admin overview' })
  }
})

// Admin: Force-disable a public share link (set sharing_status to private)
app.post('/admin/files/disable-share', express.json(), async (req, res) => {
  try {
    const supabaseAdmin = getSupabaseAdmin()
    const caller = await getAuthenticatedUser(req, supabaseAdmin)
    const callerEmail = (caller.email || '').trim().toLowerCase()

    const { data: callerAdmin } = await supabaseAdmin
      .from('admins')
      .select('role')
      .eq('email', callerEmail)
      .maybeSingle()

    if (!callerAdmin) {
      return res.status(403).json({ error: 'Administrator access required.' })
    }

    const { file_id, file_name } = req.body || {}
    if (!file_id) {
      return res.status(400).json({ error: 'file_id is required.' })
    }

    const { error: updErr } = await supabaseAdmin
      .from('shared_files')
      .update({ sharing_status: 'private' })
      .eq('id', file_id)

    if (updErr) throw updErr

    await supabaseAdmin.from('admin_activity_logs').insert({
      admin_id: caller.id,
      action: 'share_link_disabled',
      details: `Force-disabled public share link for file: ${file_name || file_id}`,
    })

    return res.status(200).json({ success: true })
  } catch (error) {
    console.error('Disable share link error:', error)
    return res.status(error.statusCode || 500).json({ error: error.message || 'Failed to disable share link' })
  }
})

// Test Backblaze B2 / S3 storage node credentials before saving
app.post('/storage-nodes/test', express.json(), async (req, res) => {
  try {
    const supabaseAdmin = getSupabaseAdmin()
    await getAuthenticatedUser(req, supabaseAdmin)

    const { endpoint, region, bucket_name, key_id, app_key } = req.body || {}
    if (!endpoint || !bucket_name || !key_id || !app_key) {
      return res.status(400).json({ error: 'endpoint, bucket_name, key_id, and app_key are required.' })
    }

    const normalizedEndpoint = normalizeEndpoint(endpoint)
    const resolvedRegion = region || inferRegion(normalizedEndpoint)

    await testStorageNodeConnection({
      endpoint: normalizedEndpoint,
      region: resolvedRegion,
      bucket_name: bucket_name.trim(),
      key_id: key_id.trim(),
      app_key: app_key.trim(),
    })

    return res.status(200).json({
      success: true,
      endpoint: normalizedEndpoint,
      region: resolvedRegion,
      encrypted_app_key: encryptAppKey(app_key.trim()),
      message: 'Connected to Backblaze B2 bucket successfully!',
    })
  } catch (error) {
    console.error('B2 connection test failed:', error)
    return res.status(400).json({
      success: false,
      error: error.message || 'Failed to connect to storage bucket.',
    })
  }
})

// Generate a short-lived signed B2 download URL (used by Cloudflare Worker for 0-egress streaming)
app.get('/b2/signed-url', async (req, res) => {
  try {
    const { node_id, object_key, file_name, mime_type } = req.query
    const workerSecret = process.env.CF_WORKER_INTERNAL_SECRET
    if (workerSecret && req.headers['x-worker-secret'] !== workerSecret) {
      return res.status(401).json({ error: 'Unauthorized worker request' })
    }

    if (!node_id || !object_key) {
      return res.status(400).json({ error: 'node_id and object_key are required' })
    }

    const supabaseAdmin = getSupabaseAdmin()
    const node = await getStorageNodeById(supabaseAdmin, node_id)
    if (!node) {
      return res.status(404).json({ error: 'Storage node not found' })
    }

    const signedUrl = await getB2SignedDownloadUrl(node, object_key, 300)
    return res.status(200).json({
      signed_url: signedUrl,
      file_name: file_name || 'file',
      mime_type: mime_type || 'application/octet-stream',
    })
  } catch (error) {
    console.error('B2 signed URL error:', error)
    return res.status(500).json({ error: error.message || 'Failed to sign B2 URL' })
  }
})

// Check how many Google Drive files remain to be migrated to Backblaze B2
app.get('/migrate-to-b2/status', async (req, res) => {
  try {
    const supabaseAdmin = getSupabaseAdmin()
    const user = await getAuthenticatedUser(req, supabaseAdmin)

    const { count: totalFiles } = await supabaseAdmin
      .from('shared_files')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('is_folder', false)
      .is('deleted_at', null)

    const { count: b2Count } = await supabaseAdmin
      .from('storage_nodes')
      .select('id', { count: 'exact', head: true })
      .eq('owner_user_id', user.id)
      .eq('is_active', true)

    return res.status(200).json({
      remaining_files: 0,
      total_files: totalFiles || 0,
      has_b2_node: (b2Count || 0) > 0,
    })
  } catch (error) {
    console.error('Migration status error:', error)
    return res.status(500).json({ error: error.message || 'Failed to check migration status' })
  }
})

app.post('/migrate-to-b2/step', async (req, res) => {
  return res.status(200).json({
    done: true,
    remaining_files: 0,
    message: 'All files have been migrated to S3 storage (B2 / R2)!',
  })
})

// Delete an object from Backblaze B2 and reclaim storage_nodes.used_bytes
app.delete('/b2/object', express.json(), async (req, res) => {
  try {
    const supabaseAdmin = getSupabaseAdmin()
    const user = await getAuthenticatedUser(req, supabaseAdmin)

    const { node_id, object_key, file_size } = req.body || {}
    if (!node_id || !object_key) {
      return res.status(400).json({ error: 'node_id and object_key are required' })
    }

    const node = await getStorageNodeById(supabaseAdmin, node_id)
    if (!node) {
      return res.status(404).json({ error: 'Storage node not found' })
    }
    if (node.owner_user_id && node.owner_user_id !== user.id) {
      return res.status(403).json({ error: 'Forbidden' })
    }

    await deleteB2Object(node, object_key)

    if (file_size && Number(file_size) > 0) {
      try {
        await supabaseAdmin.rpc('adjust_storage_node_usage', {
          p_node_id: node.id,
          p_delta: -Math.abs(Number(file_size)),
        })
      } catch (rpcErr) {
        console.error('Failed to decrement B2 usage:', rpcErr)
      }
    }

    return res.status(200).json({ success: true })
  } catch (error) {
    console.error('B2 delete object error:', error)
    return res.status(500).json({ error: error.message || 'Failed to delete B2 object' })
  }
})

// Lossless B2-to-B2 bucket migration: moves 1 file (and all its versions) per step
app.post('/b2/migrate-bucket/step', express.json(), async (req, res) => {
  try {
    const supabaseAdmin = getSupabaseAdmin()
    const user = await getAuthenticatedUser(req, supabaseAdmin)

    const { source_node_id, target_node_id } = req.body || {}
    if (!source_node_id || !target_node_id) {
      return res.status(400).json({ error: 'source_node_id and target_node_id are required.' })
    }
    if (source_node_id === target_node_id) {
      return res.status(400).json({ error: 'Source and target buckets must be different.' })
    }

    const sourceNode = await getStorageNodeById(supabaseAdmin, source_node_id)
    const targetNode = await getStorageNodeById(supabaseAdmin, target_node_id)

    if (!sourceNode || !targetNode) {
      return res.status(404).json({ error: 'Source or target storage bucket not found.' })
    }
    if (sourceNode.owner_user_id !== user.id || targetNode.owner_user_id !== user.id) {
      return res.status(403).json({ error: 'Forbidden: you do not own both buckets.' })
    }

    const { data: targetFile, error: fetchErr } = await supabaseAdmin
      .from('shared_files')
      .select('id, file_name, mime_type, file_size, parent_folder_id, b2_object_key')
      .eq('user_id', user.id)
      .eq('is_folder', false)
      .eq('storage_node_id', source_node_id)
      .not('b2_object_key', 'is', null)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle()

    if (fetchErr) throw fetchErr

    if (!targetFile) {
      // Also check any orphaned file_versions on source_node_id
      const { data: orphanVer } = await supabaseAdmin
        .from('file_versions')
        .select('id, file_id, b2_object_key')
        .eq('storage_node_id', source_node_id)
        .not('b2_object_key', 'is', null)
        .limit(1)
        .maybeSingle()

      if (!orphanVer) {
        return res.status(200).json({
          done: true,
          remaining_files: 0,
          message: 'All files have been migrated to the new Backblaze B2 bucket!',
        })
      }
    }

    const neededBytes = Number(targetFile?.file_size) || 0
    if ((Number(targetNode.used_bytes) + neededBytes) > Number(targetNode.max_bytes)) {
      return res.status(400).json({
        error: `Target bucket "${targetNode.label}" does not have enough free space for "${targetFile.file_name}".`,
      })
    }

    const copyObjectBetweenBuckets = async (oldKey, fileName, mimeType, fallbackSize) => {
      const b2Res = await getB2ObjectStream(sourceNode, oldKey)
      const contentLength = b2Res.ContentLength ?? fallbackSize ?? undefined
      const contentType = getMimeType(fileName, mimeType || b2Res.ContentType)
      const newKey = buildB2ObjectKey(user.id, fileName, targetFile.parent_folder_id || null)

      await uploadToB2(targetNode, newKey, b2Res.Body, contentType, contentLength)

      const bytesMoved = Number(contentLength) || Number(fallbackSize) || 0
      if (bytesMoved > 0) {
        try {
          await supabaseAdmin.rpc('adjust_storage_node_usage', { p_node_id: targetNode.id, p_delta: bytesMoved })
          await supabaseAdmin.rpc('adjust_storage_node_usage', { p_node_id: sourceNode.id, p_delta: -bytesMoved })
        } catch (rpcErr) {
          console.error('Failed to adjust B2 usage during bucket migration:', rpcErr)
        }
      }
      return { newKey, oldKey }
    }

    const keysToDeleteFromSource = []
    let latestNewKey = null

    const { data: versions } = await supabaseAdmin
      .from('file_versions')
      .select('id, storage_node_id, b2_object_key')
      .eq('file_id', targetFile.id)
      .order('version_number', { ascending: true })

    if (versions && versions.length > 0) {
      for (const ver of versions) {
        if (ver.storage_node_id !== source_node_id || !ver.b2_object_key) continue
        const { newKey, oldKey } = await copyObjectBetweenBuckets(
          ver.b2_object_key,
          targetFile.file_name,
          targetFile.mime_type,
          targetFile.file_size
        )
        latestNewKey = newKey
        await supabaseAdmin
          .from('file_versions')
          .update({ storage_node_id: targetNode.id, b2_object_key: newKey })
          .eq('id', ver.id)
        keysToDeleteFromSource.push(oldKey)
      }
    }

    if (!latestNewKey && targetFile.b2_object_key) {
      const { newKey, oldKey } = await copyObjectBetweenBuckets(
        targetFile.b2_object_key,
        targetFile.file_name,
        targetFile.mime_type,
        targetFile.file_size
      )
      latestNewKey = newKey
      keysToDeleteFromSource.push(oldKey)
    }

    // Update shared_files pointer (links, versions, and API keys remain 100% untouched)
    await supabaseAdmin
      .from('shared_files')
      .update({
        storage_node_id: targetNode.id,
        b2_object_key: latestNewKey,
      })
      .eq('id', targetFile.id)

    // Delete old objects from source bucket only after DB pointer is safely updated
    for (const oldKey of keysToDeleteFromSource) {
      await deleteB2Object(sourceNode, oldKey).catch((delErr) =>
        console.warn('Could not delete old B2 object after migration:', delErr)
      )
    }

    const { count: remainingAfter } = await supabaseAdmin
      .from('shared_files')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('is_folder', false)
      .eq('storage_node_id', source_node_id)
      .not('b2_object_key', 'is', null)

    return res.status(200).json({
      done: (remainingAfter || 0) === 0,
      migrated_file: { id: targetFile.id, file_name: targetFile.file_name },
      remaining_files: remainingAfter || 0,
    })
  } catch (error) {
    console.error('B2-to-B2 migration step error:', error)
    return res.status(500).json({ error: error.message || 'Bucket migration failed' })
  }
})

// Helper to authenticate user using Supabase JWT token
async function getAuthenticatedUser(req, supabaseAdmin) {
  const authHeader = req.headers.authorization || req.headers.Authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing or invalid authorization header')
  }
  const token = authHeader.split(' ')[1]
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token)
  if (error || !user) {
    throw new Error('User authentication failed: ' + (error?.message || 'Invalid session'))
  }
  return user
}

// Streaming upload endpoint using Google Drive Resumable Upload API
app.post('/upload-file', async (req, res) => {
  try {
    const supabaseAdmin = getSupabaseAdmin()

    // Authenticate user via Supabase JWT
    const user = await getAuthenticatedUser(req, supabaseAdmin)

    // Retrieve headers
    const fileName = decodeURIComponent(req.headers['x-file-name'] || '')
    const folderId = req.headers['x-folder-id']
    const fileType = req.headers['x-file-type'] || 'application/octet-stream'
    const fileSize = req.headers['x-file-size']
    const oldFileId = req.headers['x-old-file-id'] // Optional: For version replacements
    const requestedProvider = (req.headers['x-storage-provider'] || '').toLowerCase()
    const oldB2NodeId = req.headers['x-old-b2-node-id']
    const oldB2Key = req.headers['x-old-b2-key']

    if (!fileName) {
      return res.status(400).json({ error: 'Missing x-file-name header.' })
    }

    // Check if user has an active Backblaze B2 storage node (or platform pool)
    const b2Node = requestedProvider === 'gdrive'
      ? null
      : await pickStorageNodeForUpload(supabaseAdmin, user.id, Number(fileSize) || 0)

    if (b2Node) {
      const objectKey = buildB2ObjectKey(user.id, fileName, folderId && folderId !== 'b2' ? folderId : null)
      console.log(`Piping upload stream directly to Backblaze B2 (${b2Node.bucket_name}) for: ${fileName}`)

      await uploadToB2(b2Node, objectKey, req, fileType, fileSize)

      if (fileSize && Number(fileSize) > 0) {
        try {
          await supabaseAdmin.rpc('adjust_storage_node_usage', {
            p_node_id: b2Node.id,
            p_delta: Number(fileSize),
          })
        } catch (err) {
          console.error('Failed to increment B2 usage:', err)
        }
      }

      if (oldB2NodeId && oldB2Key) {
        const oldNode = await getStorageNodeById(supabaseAdmin, oldB2NodeId)
        if (oldNode) {
          await deleteB2Object(oldNode, oldB2Key).catch(err =>
            console.error('Failed to delete old B2 version:', err)
          )
          const oldFileSize = Number(req.headers['x-old-file-size']) || 0
          if (oldFileSize > 0) {
            try {
              await supabaseAdmin.rpc('adjust_storage_node_usage', {
                p_node_id: oldNode.id,
                p_delta: -Math.abs(oldFileSize),
              })
            } catch (rpcErr) {
              console.error('Failed to decrement old B2 version usage:', rpcErr)
            }
          }
        }
      }

      return res.status(200).json({
        success: true,
        storage_provider: 'b2',
        storage_node_id: b2Node.id,
        b2_object_key: objectKey,
        file_id: null,
        file_name: fileName,
        mime_type: fileType,
      })
    }

    return res.status(400).json({
      error: 'No active Backblaze B2 bucket with enough free space found. Please connect a B2 bucket in Settings.',
    })
  } catch (err) {
    console.error('Upload Proxy Error:', err)
    return res.status(400).json({ error: err.message || 'An unexpected upload error occurred.' })
  }
})

app.listen(PORT, () => {
  console.log(`Neo Transfer Download Proxy listening on port ${PORT}`)
})
