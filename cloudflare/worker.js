/**
 * Cloudflare Worker for Ultra High-Speed Google Drive Downloads
 * With Real-Time Download Logging & Supabase Owner Notifications
 * 
 * Domain: download.neofilestransfer.site
 */

const SUPABASE_URL = "https://opdeyfbbkcuqljgjldys.supabase.co"
// Use your Supabase Service Role Key or Anon Key with public table permissions
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9wZGV5ZmJia2N1cWxqZ2psZHlzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIxNDU1ODEsImV4cCI6MjA5NzcyMTU4MX0.ORIxfisjAaoxvKI7PWEGk0tPS_cP0rvG_Ytio7h4xCc"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "content-length, content-disposition",
}

const ENC_PREFIX = "enc:v1:"
const nodeCache = new Map()
const NODE_CACHE_TTL_MS = 60_000

async function isOwnerPaused(sbUrl, sbKey, userId) {
  if (!userId) return false
  try {
    const profRes = await fetch(
      `${sbUrl}/rest/v1/user_profiles?id=eq.${encodeURIComponent(userId)}&select=email&limit=1`,
      { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
    )
    if (!profRes.ok) return false
    const profs = await profRes.json()
    const email = profs?.[0]?.email?.toLowerCase()
    if (!email) return false
    const appRes = await fetch(
      `${sbUrl}/rest/v1/approved_users?email=eq.${encodeURIComponent(email)}&select=is_paused&limit=1`,
      { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
    )
    if (!appRes.ok) return false
    const rows = await appRes.json()
    return Boolean(rows?.[0]?.is_paused)
  } catch {
    return false
  }
}

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

function bytesToHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

async function sha256Hex(message) {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(message))
  return bytesToHex(digest)
}

async function hmacSha256(keyBytes, message) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    typeof keyBytes === "string" ? textEncoder.encode(keyBytes) : keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, textEncoder.encode(message)))
}

async function decryptB2AppKey(storedKey, secret) {
  if (!storedKey || typeof storedKey !== "string") return storedKey
  if (!storedKey.startsWith(ENC_PREFIX)) return storedKey
  if (!secret || !secret.trim()) {
    throw new Error("B2_ENCRYPTION_KEY missing in Worker env")
  }
  const parts = storedKey.slice(ENC_PREFIX.length).split(":")
  if (parts.length !== 3) throw new Error("Invalid encrypted B2 key format")
  const [ivHex, tagHex, dataHex] = parts
  const iv = hexToBytes(ivHex)
  const tag = hexToBytes(tagHex)
  const cipherData = hexToBytes(dataHex)
  const combined = new Uint8Array(cipherData.length + tag.length)
  combined.set(cipherData, 0)
  combined.set(tag, cipherData.length)

  const keyHash = await crypto.subtle.digest("SHA-256", textEncoder.encode(secret.trim()))
  const aesKey = await crypto.subtle.importKey("raw", keyHash, { name: "AES-GCM" }, false, ["decrypt"])
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, combined)
  return textDecoder.decode(plainBuf)
}

function awsUriEncode(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())
}

function normalizeEndpoint(endpoint) {
  const trimmed = (endpoint || "").trim().replace(/\/+$/, "")
  if (!trimmed) return ""
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

function inferRegion(endpoint, fallback = "us-west-004") {
  if (/\.r2\.cloudflarestorage\.com/i.test(endpoint || "")) return "auto"
  const match = (endpoint || "").match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i)
  return match ? match[1] : fallback
}

async function signB2GetUrl(node, objectKey, encryptionSecret, expiresIn = 300) {
  const endpointUrl = new URL(normalizeEndpoint(node.endpoint))
  const host = endpointUrl.host.toLowerCase()
  const region = node.region || inferRegion(node.endpoint)
  const accessKeyId = node.key_id
  const secretAccessKey = await decryptB2AppKey(node.app_key, encryptionSecret)

  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "")
  const dateStamp = amzDate.slice(0, 8)
  const cleanKey = objectKey.replace(/^\/+/, "")
  const encodedKey = cleanKey.split("/").map(awsUriEncode).join("/")
  const canonicalUri = `/${awsUriEncode(node.bucket_name)}/${encodedKey}`

  const params = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${accessKeyId}/${dateStamp}/${region}/s3/aws4_request`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expiresIn)],
    ["X-Amz-SignedHeaders", "host"],
  ]
  const canonicalQueryString = params
    .map(([k, v]) => `${awsUriEncode(k)}=${awsUriEncode(v)}`)
    .join("&")

  const canonicalRequest = [
    "GET",
    canonicalUri,
    canonicalQueryString,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n")

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n")

  const kDate = await hmacSha256(`AWS4${secretAccessKey}`, dateStamp)
  const kRegion = await hmacSha256(kDate, region)
  const kService = await hmacSha256(kRegion, "s3")
  const kSigning = await hmacSha256(kService, "aws4_request")
  const signature = bytesToHex(await hmacSha256(kSigning, stringToSign))

  return `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`
}

async function getStorageNodeDirect(sbUrl, serviceKey, nodeId) {
  const cached = nodeCache.get(nodeId)
  if (cached && Date.now() - cached.ts < NODE_CACHE_TTL_MS) {
    return cached.node
  }
  const res = await fetch(
    `${sbUrl}/rest/v1/storage_nodes?id=eq.${encodeURIComponent(nodeId)}&select=id,endpoint,region,bucket_name,key_id,app_key&limit=1`,
    {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    }
  )
  if (!res.ok) return null
  const rows = await res.json()
  if (!rows || rows.length === 0) return null
  nodeCache.set(nodeId, { node: rows[0], ts: Date.now() })
  return rows[0]
}

function parseUserAgent(ua) {
  const userAgent = ua || ""
  const isMobile = /mobile|android|iphone|ipad/i.test(userAgent)
  const deviceType = isMobile ? "Mobile" : "Desktop"
  const browser = /chrome/i.test(userAgent) ? "Chrome" : /firefox/i.test(userAgent) ? "Firefox" : /safari/i.test(userAgent) ? "Safari" : /edge/i.test(userAgent) ? "Edge" : "Browser"
  const os = /android/i.test(userAgent) ? "Android" : /windows/i.test(userAgent) ? "Windows" : /mac/i.test(userAgent) ? "macOS" : /linux/i.test(userAgent) ? "Linux" : /ios|iphone|ipad/i.test(userAgent) ? "iOS" : "OS"
  return { deviceType, browser, os }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders })
    }

    const url = new URL(request.url)
    const pathname = url.pathname.replace(/\/+$/, "")
    const hash = url.searchParams.get("hash")
    const isStream = url.searchParams.get("stream") === "true"
    const isPreview = isStream || url.searchParams.get("preview") === "true" || url.searchParams.get("inline") === "true"
    const skipIncrement = url.searchParams.get("skip_increment") === "true" || isPreview

    const sbUrl = env?.SUPABASE_URL || SUPABASE_URL
    const sbKey = env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_KEY || SUPABASE_KEY

    // Health / Ping / Keep-Alive Endpoint (keeps Supabase PostgreSQL awake & active)
    if (pathname === "/ping" || pathname === "/health" || pathname === "/keep-alive" || (!hash && (pathname === "" || pathname === "/"))) {
      try {
        const pingDb = await fetch(
          `${sbUrl}/rest/v1/shared_files?select=id&limit=1`,
          {
            headers: {
              apikey: sbKey,
              Authorization: `Bearer ${sbKey}`,
            },
          }
        )
        const dbStatus = pingDb.ok ? "healthy" : `status ${pingDb.status}`
        return new Response(
          JSON.stringify({
            status: "ok",
            message: "Neo Files Edge Worker & Supabase DB are active!",
            database: dbStatus,
            timestamp: new Date().toISOString()
          }, null, 2),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              ...corsHeaders
            }
          }
        )
      } catch (err) {
        return new Response(
          JSON.stringify({
            status: "error",
            message: "Ping failed to reach Supabase",
            error: err.message
          }),
          {
            status: 500,
            headers: {
              "Content-Type": "application/json",
              ...corsHeaders
            }
          }
        )
      }
    }

    const fileId = url.searchParams.get("file_id")

    if (!hash && !fileId) {
      return new Response(
        JSON.stringify({ error: "File Hash or File ID is required" }),
        { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
      )
    }

    try {
      let file = null

      // 0. Direct lookup by file_id
      if (fileId) {
        const fileByIdRes = await fetch(
          `${sbUrl}/rest/v1/shared_files?id=eq.${fileId}&select=id,file_name,mime_type,file_size,sharing_status,storage_provider,storage_node_id,b2_object_key,user_id,is_folder,file_versions(storage_provider,storage_node_id,b2_object_key,version_number)`,
          {
            headers: {
              apikey: sbKey,
              Authorization: `Bearer ${sbKey}`,
            },
          }
        )
        if (fileByIdRes.ok) {
          const list = await fileByIdRes.json()
          if (list && list.length > 0) {
            file = list[0]
          }
        }
      }

      // 1. Fetch file record by unique_share_hash
      if (!file && hash) {
        const fileRes = await fetch(
          `${sbUrl}/rest/v1/shared_files?unique_share_hash=eq.${hash}&select=id,file_name,mime_type,file_size,sharing_status,storage_provider,storage_node_id,b2_object_key,user_id,is_folder,file_versions(storage_provider,storage_node_id,b2_object_key,version_number)`,
          {
            headers: {
              apikey: sbKey,
              Authorization: `Bearer ${sbKey}`,
            },
          }
        )

        if (fileRes.ok) {
          const list = await fileRes.json()
          if (list && list.length > 0) {
            file = list[0]
          }
        }
      }

      // If not found in standard shared_files, check custom_share_links
      let customLink = null
      if (!file) {
        const linkRes = await fetch(
          `${sbUrl}/rest/v1/custom_share_links?custom_share_hash=eq.${hash}&select=*`,
          {
            headers: {
              apikey: sbKey,
              Authorization: `Bearer ${sbKey}`,
            },
          }
        )
        if (linkRes.ok) {
          const links = await linkRes.json()
          if (links && links.length > 0) {
            customLink = links[0]
            if (customLink.expires_at && new Date(customLink.expires_at) < new Date()) {
              return new Response(JSON.stringify({ error: "Share link has expired" }), { status: 410, headers: corsHeaders })
            }
            if (customLink.max_downloads && customLink.download_count >= customLink.max_downloads) {
              return new Response(JSON.stringify({ error: "Download limit reached" }), { status: 410, headers: corsHeaders })
            }

            const linkedFileRes = await fetch(
              `${sbUrl}/rest/v1/shared_files?id=eq.${customLink.file_id}&select=id,file_name,mime_type,file_size,sharing_status,storage_provider,storage_node_id,b2_object_key,user_id,is_folder,file_versions(storage_provider,storage_node_id,b2_object_key,version_number)`,
              {
                headers: {
                  apikey: sbKey,
                  Authorization: `Bearer ${sbKey}`,
                },
              }
            )
            if (linkedFileRes.ok) {
              const linkedList = await linkedFileRes.json()
              if (linkedList && linkedList.length > 0) {
                file = linkedList[0]
              }
            }
          }
        }
      }

      // Check PIN if protected
      const pin = url.searchParams.get("pin") || request.headers.get("x-share-pin")
      if (customLink && customLink.pin_code && customLink.pin_code.trim() !== (pin || "").trim()) {
        return new Response(
          JSON.stringify({ error: "PIN protection required to download this file.", requires_pin: true }),
          { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
        )
      }

      if (!file) {
        return new Response(
          JSON.stringify({ error: "File not found or link has expired" }),
          { status: 404, headers: { "Content-Type": "application/json", ...corsHeaders } }
        )
      }

      // Fast status-only check for DownloadPage UI (returns paused state without downloading)
      if (url.searchParams.get("check_status") === "true") {
        const paused = await isOwnerPaused(sbUrl, sbKey, file.user_id)
        return new Response(
          JSON.stringify({ paused }),
          { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
        )
      }

      // If it's a folder, redirect to Render proxy for dynamic ZIP compilation
      if (file.is_folder) {
        return Response.redirect(`https://api.neofilestransfer.site/download-file?${url.searchParams.toString()}`, 302)
      }

      // Check embedded file_versions entry for active storage target (zero extra roundtrip)
      let latestVersion = null
      if (Array.isArray(file.file_versions) && file.file_versions.length > 0) {
        latestVersion = file.file_versions.reduce((best, cur) =>
          (cur.version_number || 0) > (best.version_number || 0) ? cur : best
        )
      }

      const activeProvider = latestVersion?.storage_provider || file.storage_provider || "b2"
      const activeNodeId = latestVersion?.storage_node_id || file.storage_node_id
      const activeB2Key = latestVersion?.b2_object_key || file.b2_object_key

      if (activeProvider !== "b2" || !activeNodeId || !activeB2Key) {
        return new Response(
          JSON.stringify({ error: "File is not stored on Backblaze B2." }),
          { status: 404, headers: { "Content-Type": "application/json", ...corsHeaders } }
        )
      }

      const clientRange = request.headers.get("range")
      const proxyBase = (env?.PROXY_URL || "https://api.neofilestransfer.site").replace(/\/+$/, "")

      const b2Headers = clientRange ? { Range: clientRange } : {}

      // Run paused-owner check in parallel with storage node lookup (0ms extra sequential latency)
      let signed_url = null
      let ownerPaused = false
      if (env?.SUPABASE_SERVICE_ROLE_KEY) {
        try {
          const [pausedResult, node] = await Promise.all([
            isOwnerPaused(sbUrl, sbKey, file.user_id),
            getStorageNodeDirect(sbUrl, env.SUPABASE_SERVICE_ROLE_KEY, activeNodeId),
          ])
          ownerPaused = pausedResult
          if (!ownerPaused && node) {
            signed_url = await signB2GetUrl(node, activeB2Key, env?.B2_ENCRYPTION_KEY, 300)
          }
        } catch (edgeSignErr) {
          console.warn("Edge B2 sign fallback to proxy:", edgeSignErr.message)
        }
      } else {
        ownerPaused = await isOwnerPaused(sbUrl, sbKey, file.user_id)
      }

      if (ownerPaused) {
        return new Response(
          JSON.stringify({ error: "This file is unavailable because the owner account is currently paused." }),
          { status: 403, headers: { "Content-Type": "application/json", ...corsHeaders } }
        )
      }

      // Fallback path: Render Proxy /b2/signed-url (if Worker secrets not yet configured)
      if (!signed_url) {
        const signHeaders = {}
        if (env?.CF_WORKER_INTERNAL_SECRET) {
          signHeaders["x-worker-secret"] = env.CF_WORKER_INTERNAL_SECRET
        }
        const signRes = await fetch(
          `${proxyBase}/b2/signed-url?node_id=${encodeURIComponent(activeNodeId)}&object_key=${encodeURIComponent(activeB2Key)}`,
          { headers: signHeaders }
        )
        if (!signRes.ok) {
          return Response.redirect(`${proxyBase}/download-file?${url.searchParams.toString()}`, 302)
        }
        const signData = await signRes.json()
        signed_url = signData.signed_url
      }

      const driveRes = await fetch(signed_url, { headers: b2Headers })

      if (!driveRes.ok && driveRes.status !== 206) {
        return Response.redirect(`${proxyBase}/download-file?${url.searchParams.toString()}`, 302)
      }

      // 4. Build high-performance streaming response headers
      const resHeaders = new Headers(driveRes.headers)
      resHeaders.set("Content-Disposition", `${isPreview ? "inline" : "attachment"}; filename="${encodeURIComponent(file.file_name)}"; filename*=UTF-8''${encodeURIComponent(file.file_name)}`)
      resHeaders.set("Content-Type", file.mime_type || driveRes.headers.get("content-type") || "application/octet-stream")
      resHeaders.set("Cache-Control", "no-cache, no-store, must-revalidate")
      resHeaders.set("X-Storage-Provider", "b2")

      for (const [k, v] of Object.entries(corsHeaders)) {
        resHeaders.set(k, v)
      }

      // 5. ASYNCHRONOUS NON-BLOCKING DOWNLOAD LOG & NOTIFICATION (Zero latency impact!)
      if (!skipIncrement && ctx?.waitUntil) {
        ctx.waitUntil(
          (async () => {
            try {
              const { deviceType, browser, os } = parseUserAgent(request.headers.get("user-agent"))

              // A. Increment download count RPC
              fetch(`${sbUrl}/rest/v1/rpc/increment_download_count`, {
                method: "POST",
                headers: {
                  apikey: sbKey,
                  Authorization: `Bearer ${sbKey}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({ file_id: file.id }),
              }).catch(() => {})

              // B. If custom link, increment count & handle one-time expiration
              if (customLink) {
                fetch(`${sbUrl}/rest/v1/rpc/increment_custom_share_download_count`, {
                  method: "POST",
                  headers: {
                    apikey: sbKey,
                    Authorization: `Bearer ${sbKey}`,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({ link_id: customLink.id }),
                }).catch(() => {})

                if (customLink.is_one_time) {
                  fetch(`${sbUrl}/rest/v1/custom_share_links?id=eq.${customLink.id}`, {
                    method: "PATCH",
                    headers: {
                      apikey: sbKey,
                      Authorization: `Bearer ${sbKey}`,
                      "Content-Type": "application/json",
                      Prefer: "return=minimal",
                    },
                    body: JSON.stringify({ expires_at: new Date().toISOString(), is_active: false }),
                  }).catch(() => {})
                }
              }

              // C. Insert into file_download_logs (triggers notification)
              await fetch(`${sbUrl}/rest/v1/file_download_logs`, {
                method: "POST",
                headers: {
                  apikey: sbKey,
                  Authorization: `Bearer ${sbKey}`,
                  "Content-Type": "application/json",
                  Prefer: "return=minimal",
                },
                body: JSON.stringify({
                  file_id: file.id,
                  owner_id: file.user_id,
                  custom_link_id: customLink ? customLink.id : null,
                  device_type: deviceType,
                  browser: browser,
                  os: os,
                }),
              })

              // C2. Auto-purge download logs older than 30 days & reset stale counts
              fetch(`${sbUrl}/rest/v1/rpc/cleanup_old_file_download_logs`, {
                method: "POST",
                headers: {
                  apikey: sbKey,
                  Authorization: `Bearer ${sbKey}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({ retention_days: 30 }),
              }).catch(() => {})

              // D. Dispatch instant Owner Push Notification via FCM
              fetch(`${sbUrl}/functions/v1/broadcast-notification`, {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${sbKey}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  title: "📥 File Downloaded",
                  body: `Someone just downloaded "${file.file_name}" (${deviceType} • ${os}).`,
                  targetType: "user",
                  target: file.user_id,
                  dataPayload: {
                    type: "download_alert",
                    file_id: file.id,
                  },
                }),
              }).catch(() => {})
            } catch (bgErr) {
              console.error("Cloudflare background log error:", bgErr)
            }
          })()
        )
      }

      return new Response(driveRes.body, {
        status: driveRes.status,
        headers: resHeaders,
      })

    } catch (err) {
      console.error("Cloudflare Worker Error:", err)
      return new Response(
        JSON.stringify({ error: err.message || "An unexpected worker error occurred" }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      )
    }
  },

  async scheduled(event, env, ctx) {
    const sbUrl = env?.SUPABASE_URL || SUPABASE_URL
    const sbKey = env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_KEY || SUPABASE_KEY

    const tasks = [
      // 1. Keep Supabase PostgreSQL awake & active
      fetch(`${sbUrl}/rest/v1/shared_files?select=id&limit=1`, {
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
        },
      }).catch((err) => console.error("Cron Supabase ping failed:", err)),
    ]

    // 2. Keep Render Proxy awake if PROXY_URL env var is configured
    const proxyUrl = env?.PROXY_URL?.replace(/\/+$/, "")
    if (proxyUrl) {
      tasks.push(
        fetch(`${proxyUrl}/health`, {
          headers: {
            "User-Agent": "NeoFiles-Cloudflare-KeepAlive/1.0",
          },
        }).catch((err) => console.error("Cron Proxy ping failed:", err))
      )
    }

    ctx.waitUntil(Promise.allSettled(tasks))
  },
}
