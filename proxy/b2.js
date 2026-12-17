import crypto from 'crypto'
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListObjectVersionsCommand,
  ListObjectsV2Command,
  HeadBucketCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const ENC_PREFIX = 'enc:v1:'

function getAesKey() {
  const secret = process.env.B2_ENCRYPTION_KEY
  if (!secret || !secret.trim()) return null
  return crypto.createHash('sha256').update(secret.trim()).digest()
}

/**
 * Encrypt a Backblaze B2 Application Key with AES-256-GCM if B2_ENCRYPTION_KEY is configured.
 */
export function encryptAppKey(plainKey) {
  const raw = (plainKey || '').trim()
  if (!raw || raw.startsWith(ENC_PREFIX)) return raw
  const key = getAesKey()
  if (!key) return raw
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${ENC_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`
}

/**
 * Decrypt a stored Application Key if it has the enc:v1: prefix; otherwise return as-is (backward compatible).
 */
export function decryptAppKey(storedKey) {
  if (!storedKey || typeof storedKey !== 'string') return storedKey
  if (!storedKey.startsWith(ENC_PREFIX)) return storedKey
  const key = getAesKey()
  if (!key) {
    throw new Error('B2_ENCRYPTION_KEY is missing on the proxy server to decrypt stored credentials.')
  }
  const parts = storedKey.slice(ENC_PREFIX.length).split(':')
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted B2 credential format.')
  }
  const [ivHex, tagHex, dataHex] = parts
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'))
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ])
  return decrypted.toString('utf8')
}

/**
 * Normalize an S3/Backblaze B2 endpoint URL so it always starts with https://
 */
export function normalizeEndpoint(endpoint) {
  const trimmed = (endpoint || '').trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

/**
 * Infer AWS/B2/R2 region from endpoint URL (e.g. s3.us-west-004.backblazeb2.com -> us-west-004, *.r2.cloudflarestorage.com -> auto)
 */
export function inferRegion(endpoint, fallback = 'us-west-004') {
  if (/\.r2\.cloudflarestorage\.com/i.test(endpoint || '')) return 'auto'
  const match = (endpoint || '').match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i)
  if (match) return match[1]
  return fallback || 'us-east-1'
}

/**
 * Create an S3Client for a given storage_nodes row (supports Backblaze B2 and Cloudflare R2).
 */
export function createS3ClientForNode(node) {
  const endpoint = normalizeEndpoint(node.endpoint)
  const isR2 = /\.r2\.cloudflarestorage\.com/i.test(endpoint)
  const region = isR2 ? 'auto' : (node.region || inferRegion(endpoint))
  return new S3Client({
    endpoint,
    region,
    credentials: {
      accessKeyId: node.key_id,
      secretAccessKey: decryptAppKey(node.app_key),
    },
    forcePathStyle: isR2,
  })
}

/**
 * Verify bucket credentials using HeadBucket (with ListObjectsV2 fallback for R2 Object-scoped tokens).
 */
export async function testStorageNodeConnection(node) {
  const client = createS3ClientForNode(node)
  try {
    await client.send(new HeadBucketCommand({ Bucket: node.bucket_name }))
    return true
  } catch (headErr) {
    try {
      await client.send(new ListObjectsV2Command({ Bucket: node.bucket_name, MaxKeys: 1 }))
      return true
    } catch (listErr) {
      const status = listErr?.$metadata?.httpStatusCode || headErr?.$metadata?.httpStatusCode
      const msg = (listErr?.message && listErr.message !== 'UnknownError')
        ? listErr.message
        : (headErr?.message && headErr.message !== 'UnknownError')
          ? headErr.message
          : `S3 connection failed (HTTP ${status || 'unknown'}). Please check Bucket Name, Endpoint, and API Keys.`
      throw new Error(msg)
    }
  }
}

/**
 * Pick an active storage node with enough free space for `fileSize`.
 * Priority:
 *   1. User's own BYOS nodes (owner_user_id === userId)
 *   2. Platform pool nodes (is_platform_pool === true)
 */
export async function pickStorageNodeForUpload(supabaseAdmin, userId, fileSize = 0) {
  const needed = Number(fileSize) || 0

  if (userId) {
    const { data: userNodes, error: userErr } = await supabaseAdmin
      .from('storage_nodes')
      .select('*')
      .eq('owner_user_id', userId)
      .eq('is_active', true)
      .order('priority', { ascending: true })
      .order('used_bytes', { ascending: true })

    if (!userErr && userNodes && userNodes.length > 0) {
      const fit = userNodes.find(n => (Number(n.used_bytes) + needed) <= Number(n.max_bytes))
      if (fit) return fit
    }
  }

  const { data: poolNodes, error: poolErr } = await supabaseAdmin
    .from('storage_nodes')
    .select('*')
    .eq('is_platform_pool', true)
    .eq('is_active', true)
    .order('priority', { ascending: true })
    .order('used_bytes', { ascending: true })

  if (!poolErr && poolNodes && poolNodes.length > 0) {
    const fit = poolNodes.find(n => (Number(n.used_bytes) + needed) <= Number(n.max_bytes))
    if (fit) return fit
  }

  return null
}

/**
 * Fetch a storage_nodes record by ID.
 */
export async function getStorageNodeById(supabaseAdmin, nodeId) {
  if (!nodeId) return null
  const { data, error } = await supabaseAdmin
    .from('storage_nodes')
    .select('*')
    .eq('id', nodeId)
    .single()
  if (error || !data) return null
  return data
}

/**
 * Build a deterministic, collision-free object key in the bucket.
 */
export function buildB2ObjectKey(userId, fileName, folderId = null) {
  const safeName = (fileName || 'file').replace(/[^a-zA-Z0-9._-]/g, '_')
  const uid = crypto.randomUUID().replace(/-/g, '').slice(0, 12)
  const folderSeg = folderId ? `folders/${folderId}/` : ''
  return `users/${userId}/${folderSeg}${uid}_${safeName}`
}

/**
 * Upload a stream or Buffer to Backblaze B2 via S3 PutObject.
 */
export async function uploadToB2(node, objectKey, body, contentType = 'application/octet-stream', contentLength = undefined) {
  const client = createS3ClientForNode(node)
  const params = {
    Bucket: node.bucket_name,
    Key: objectKey,
    Body: body,
    ContentType: contentType,
  }
  if (contentLength && Number.isFinite(Number(contentLength))) {
    params.ContentLength = Number(contentLength)
  }
  await client.send(new PutObjectCommand(params))
  return { objectKey, bucket: node.bucket_name }
}

/**
 * Fetch an object stream from Backblaze B2 with optional Range support.
 */
export async function getB2ObjectStream(node, objectKey, rangeHeader = null) {
  const client = createS3ClientForNode(node)
  const params = {
    Bucket: node.bucket_name,
    Key: objectKey,
  }
  if (rangeHeader) {
    params.Range = rangeHeader
  }
  return client.send(new GetObjectCommand(params))
}

/**
 * Generate a short-lived presigned GET URL for Cloudflare Worker / direct download.
 */
export async function getB2SignedDownloadUrl(node, objectKey, expiresInSeconds = 300) {
  const client = createS3ClientForNode(node)
  const cmd = new GetObjectCommand({
    Bucket: node.bucket_name,
    Key: objectKey,
  })
  return getSignedUrl(client, cmd, { expiresIn: expiresInSeconds })
}

/**
 * Permanently delete an object (and all its versions/delete-markers in B2) so it is completely purged.
 */
export async function deleteB2Object(node, objectKey) {
  if (!node || !objectKey) return
  const client = createS3ClientForNode(node)
  try {
    const listed = await client.send(new ListObjectVersionsCommand({
      Bucket: node.bucket_name,
      Prefix: objectKey,
    }))
    const targets = [
      ...(listed.Versions || []),
      ...(listed.DeleteMarkers || []),
    ].filter(v => v.Key === objectKey)

    if (targets.length > 0) {
      for (const v of targets) {
        await client.send(new DeleteObjectCommand({
          Bucket: node.bucket_name,
          Key: objectKey,
          ...(v.VersionId ? { VersionId: v.VersionId } : {}),
        }))
      }
      return
    }
  } catch (listErr) {
    console.warn('ListObjectVersions fallback to simple DeleteObject:', listErr?.message)
  }

  await client.send(new DeleteObjectCommand({
    Bucket: node.bucket_name,
    Key: objectKey,
  }))
}
