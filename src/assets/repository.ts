// Asset store: user images/videos as blobs in IndexedDB (database upgraded
// to v2 with an `assets` store). Every import is DECODE-verified — a file
// extension proves nothing — and size/resolution/duration limits are
// enforced with explicit errors, never silent conversion.
import {
  IMAGE_MAX_BYTES, IMAGE_MAX_EDGE, VIDEO_MAX_BYTES, VIDEO_MAX_DURATION,
  VIDEO_MAX_HEIGHT, VIDEO_MAX_WIDTH, isImageMime, isVideoMime,
  type AssetMetadata,
} from './types'

const DATABASE = 'vj-scenes'
const ASSET_STORE = 'assets'
/** Asset blobs are keyed by asset id; metadata rides a companion record. */
interface AssetRecord {
  metadata: AssetMetadata
  blob: Blob
}

let dbPromise: Promise<IDBDatabase> | null = null

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable; assets cannot be stored'))
      return
    }
    const request = indexedDB.open(DATABASE, 2)
    request.onblocked = () => reject(new Error('Asset storage is blocked by another tab. Close other VJ tabs and retry.'))
    request.onerror = () => reject(request.error ?? new Error('Could not open asset storage'))
    request.onupgradeneeded = () => {
      const db = request.result
      // v1 (scene workspace) may already exist from earlier app versions.
      if (!db.objectStoreNames.contains('workspace')) db.createObjectStore('workspace')
      if (!db.objectStoreNames.contains(ASSET_STORE)) db.createObjectStore(ASSET_STORE)
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
  return dbPromise
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await openDatabase()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(ASSET_STORE, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
    tx.onabort = () => reject(tx.error ?? new Error('Asset transaction aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('Asset transaction failed'))
    const request = run(tx.objectStore(ASSET_STORE))
    // A successful put can still roll back; completion is the truth.
    tx.oncomplete = () => resolve(request ? (request as IDBRequest<T>).result : undefined as T)
  })
}

export async function computeSha256(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  const bytes = new Uint8Array(digest)
  let hex = ''
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0')
  return hex
}

/** Decode-verify an image: dimensions from an actual bitmap decode. */
async function probeImage(blob: Blob): Promise<{ width: number; height: number }> {
  if ('createImageBitmap' in window) {
    const bitmap = await createImageBitmap(blob)
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size
  }
  throw new Error('This browser cannot decode images')
}

/** Decode-verify a video via a detached <video> element's metadata. */
async function probeVideo(blob: Blob): Promise<{ width: number; height: number; duration: number }> {
  const url = URL.createObjectURL(blob)
  try {
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'metadata'
    video.src = url
    const meta = await new Promise<{ width: number; height: number; duration: number }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Video metadata timed out — the file may not decode')), 15000)
      video.onloadedmetadata = () => {
        clearTimeout(timer)
        if (!video.videoWidth || !video.videoHeight) {
          reject(new Error('Video has no decodable picture track'))
          return
        }
        resolve({ width: video.videoWidth, height: video.videoHeight, duration: video.duration })
      }
      video.onerror = () => {
        clearTimeout(timer)
        reject(new Error('This browser cannot decode that video (try MP4/H.264 or WebM)'))
      }
    })
    return meta
  } finally {
    URL.revokeObjectURL(url)
  }
}

export interface ImportResult {
  metadata: AssetMetadata
  /** True when an identical asset (same hash) already existed. */
  deduplicated: boolean
}

/** Validate + store one user file. Throws with a user-facing reason. */
export async function importAsset(file: File): Promise<ImportResult> {
  const mime = file.type || 'application/octet-stream'
  if (isImageMime(mime)) {
    if (file.size > IMAGE_MAX_BYTES) throw new Error(`Image is ${Math.round(file.size / 1024 / 1024)}MB — the limit is 20MB`)
    const { width, height } = await probeImage(file)
    if (Math.max(width, height) > IMAGE_MAX_EDGE) throw new Error(`Image is ${width}x${height} — max edge is 8192px`)
    return persist(file, mime, width, height)
  }
  if (isVideoMime(mime)) {
    if (file.size > VIDEO_MAX_BYTES) throw new Error(`Video is ${Math.round(file.size / 1024 / 1024)}MB — the limit is 250MB`)
    const { width, height, duration } = await probeVideo(file)
    if (width > VIDEO_MAX_WIDTH || height > VIDEO_MAX_HEIGHT) throw new Error(`Video is ${width}x${height} — max is 1920x1080`)
    if (!Number.isFinite(duration) || duration > VIDEO_MAX_DURATION) throw new Error('Video must be at most 120 seconds')
    const result = await persist(file, mime, width, height)
    return { ...result, metadata: { ...result.metadata, duration } }
  }
  throw new Error(`Unsupported file type: ${mime || 'unknown'}`)
}

async function persist(file: File, mime: string, width: number, height: number): Promise<ImportResult> {
  const buffer = await file.arrayBuffer()
  const sha256 = await computeSha256(buffer)
  const existing = await findByHash(sha256)
  if (existing) {
    // Same content is already stored — no duplicate bytes.
    let deduplicated = true
    try {
      await withStore('readwrite', (store) => store.put({ metadata: existing, blob: new Blob([buffer], { type: mime }) }, existing.id))
      deduplicated = true
    } catch {
      deduplicated = false
    }
    return { metadata: existing, deduplicated }
  }
  const metadata: AssetMetadata = {
    id: crypto.randomUUID(),
    sha256,
    name: file.name.slice(0, 120),
    mime,
    byteSize: file.size,
    width,
    height,
  }
  await withStore('readwrite', (store) => store.put({ metadata, blob: new Blob([buffer], { type: mime }) }, metadata.id))
  return { metadata, deduplicated: false }
}

async function findByHash(sha256: string): Promise<AssetMetadata | null> {
  const records = await listAssets()
  return records.find((asset) => asset.sha256 === sha256) ?? null
}

export async function getAssetBlob(id: string): Promise<Blob | null> {
  try {
    const record = await withStore<AssetRecord | undefined>('readonly', (store) => store.get(id))
    return record?.blob ?? null
  } catch {
    return null
  }
}

export async function listAssets(): Promise<AssetMetadata[]> {
  try {
    const records = await withStore<AssetRecord[]>('readonly', (store) => store.getAll() as IDBRequest<AssetRecord[]>)
    return records.map((record) => record.metadata)
  } catch {
    return []
  }
}

export async function deleteAsset(id: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(id))
}

/** Rough quota check before large writes; throws with a reason when full. */
export async function assertQuota(incomingBytes: number): Promise<void> {
  if (!navigator.storage?.estimate) return
  const { usage = 0, quota = 0 } = await navigator.storage.estimate()
  if (quota > 0 && usage + incomingBytes > quota * 0.9) {
    throw new Error(`Not enough storage (${Math.round((quota - usage) / 1024 / 1024)}MB free of ${Math.round(quota / 1024 / 1024)}MB)`)
  }
}
