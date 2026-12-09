// Asset metadata — pure types, node-test safe.
export interface AssetMetadata {
  id: string
  /** Content hash for dedupe and archive filenames. */
  sha256: string
  name: string
  mime: string
  byteSize: number
  width: number
  height: number
  /** Seconds; video only. */
  duration?: number
}

export const IMAGE_MAX_BYTES = 20 * 1024 * 1024
export const IMAGE_MAX_EDGE = 8192
export const VIDEO_MAX_BYTES = 250 * 1024 * 1024
export const VIDEO_MAX_WIDTH = 1920
export const VIDEO_MAX_HEIGHT = 1080
export const VIDEO_MAX_DURATION = 120

export function isImageMime(mime: string): boolean {
  return mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp' || mime === 'image/gif' || mime === 'image/avif'
}

export function isVideoMime(mime: string): boolean {
  return mime === 'video/mp4' || mime === 'video/webm' || mime === 'video/quicktime'
}
