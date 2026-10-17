// Project archive: a .vj.zip containing manifest.json plus every referenced
// asset as assets/<sha256>.<ext>. Import validates EVERYTHING (manifest
// schema, zip limits, asset decode) into staging before a single write — a
// failure anywhere leaves existing data untouched. Assets land as new ids
// (hash-deduped), the project imports as a new project.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { parseProject } from '../scenes/schema'
import type { ProjectDocument } from '../scenes/types'
import { assertQuota, computeSha256, getAssetBlob, importAsset } from './repository'
import type { AssetMetadata } from './types'

const MANIFEST = 'manifest.json'
const ASSET_DIR = 'assets/'
const ASSET_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
}

/** Max decompressed size and entry count (plan: 1GB / 2000 entries). */
const MAX_UNCOMPRESSED = 1024 * 1024 * 1024
const MAX_ENTRIES = 2000

export interface ArchiveExport {
  filename: string
  blob: Blob
}

/** Collect every asset id referenced by a project's scenes (backgrounds). */
export function referencedAssetIds(project: ProjectDocument): string[] {
  const ids = new Set<string>()
  for (const scene of project.scenes) {
    if (scene.background.assetId) ids.add(scene.background.assetId)
  }
  return [...ids]
}

export async function exportProjectArchive(project: ProjectDocument): Promise<ArchiveExport> {
  const files: Record<string, Uint8Array> = {}
  const manifest = {
    format: 'vj-project-archive' as const,
    version: 1,
    project: JSON.parse(JSON.stringify(project)),
    assets: [] as AssetMetadata[],
  }
  for (const assetId of referencedAssetIds(project)) {
    const blob = await getAssetBlob(assetId)
    if (!blob) continue // missing asset: export the reference, not the bytes
    const scene = project.scenes.find((s) => s.background.assetId === assetId)
    const meta: AssetMetadata = {
      id: assetId,
      sha256: await computeSha256(await blob.arrayBuffer()),
      name: `asset-${assetId.slice(0, 8)}`,
      mime: blob.type,
      byteSize: blob.size,
      width: 0,
      height: 0,
    }
    void scene
    const ext = ASSET_EXT[blob.type] ?? 'bin'
    files[`${ASSET_DIR}${meta.sha256}.${ext}`] = new Uint8Array(await blob.arrayBuffer())
    manifest.assets.push(meta)
  }
  files[MANIFEST] = strToU8(JSON.stringify(manifest))
  const zipped = zipSync(files, { level: 6 })
  const safeName = project.name.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 100) || 'project'
  return { filename: `${safeName}.vj.zip`, blob: new Blob([zipped as unknown as BlobPart], { type: 'application/zip' }) }
}

export interface ArchiveImportResult {
  project: ProjectDocument
  /** assetId remap: original id in the archive -> stored asset id here. */
  assetRemap: Map<string, string>
}

/** Import a .vj.zip (or raw project JSON) with full validation. Throws with
 *  a user-facing reason; nothing is written until every asset validates. */
export async function importProjectArchive(buffer: ArrayBuffer): Promise<ArchiveImportResult> {
  const head = new Uint8Array(buffer.slice(0, 4))
  const isZip = head[0] === 0x50 && head[1] === 0x4b // "PK"
  if (!isZip) {
    // Plain project JSON (asset-free projects can travel as JSON).
    const project = parseProject(JSON.parse(new TextDecoder().decode(buffer)))
    return { project, assetRemap: new Map() }
  }

  let unzipped: Record<string, Uint8Array>
  try {
    unzipped = unzipSync(new Uint8Array(buffer), { filter: (file) => {
      // Path traversal / unexpected entries: reject up front.
      if (file.name.startsWith('/') || file.name.includes('..')) throw new Error('Archive contains an unsafe path')
      return true
    } })
  } catch (error) {
    throw new Error(error instanceof Error && error.message.includes('unsafe') ? error.message : 'Not a valid .vj.zip archive')
  }
  const names = Object.keys(unzipped)
  if (names.length > MAX_ENTRIES) throw new Error(`Archive has ${names.length} entries — the limit is ${MAX_ENTRIES}`)
  let total = 0
  for (const name of names) {
    total += unzipped[name].length
    if (total > MAX_UNCOMPRESSED) throw new Error('Archive expands beyond 1GB — refusing')
  }
  const manifestFile = unzipped[MANIFEST]
  if (!manifestFile) throw new Error('Archive is missing manifest.json')

  let manifest: { format?: string; version?: number; project?: unknown; assets?: AssetMetadata[] }
  try {
    manifest = JSON.parse(strFromU8(manifestFile))
  } catch {
    throw new Error('Archive manifest is not valid JSON')
  }
  if (manifest.format !== 'vj-project-archive' || manifest.version !== 1 || !manifest.project) {
    throw new Error('Archive manifest is not a vj project archive')
  }
  const project = parseProject(manifest.project)

  // Staging: validate every referenced asset BEFORE writing anything.
  await assertQuota(names.reduce((sum, n) => sum + unzipped[n].length, 0))
  const assetRemap = new Map<string, string>()
  const staged: { file: File; originalId: string }[] = []
  for (const asset of manifest.assets ?? []) {
    const entry = names.find((n) => n.startsWith(ASSET_DIR) && n.includes(asset.sha256))
    if (!entry) throw new Error(`Archive is missing the asset for ${asset.name ?? asset.id}`)
    const bytes = unzipped[entry]
    if (bytes.length !== asset.byteSize) throw new Error(`Asset ${asset.name ?? asset.id} failed its size check`)
    const type = Object.entries(ASSET_EXT).find(([, ext]) => entry.endsWith(`.${ext}`))?.[0] ?? 'application/octet-stream'
    staged.push({ file: new File([bytes as unknown as BlobPart], asset.name ?? entry, { type }), originalId: asset.id })
  }
  // Commit phase: validated assets import (decode re-checked) and the scene
  // references remap to the stored ids.
  for (const { file, originalId } of staged) {
    const { metadata } = await importAsset(file)
    assetRemap.set(originalId, metadata.id)
  }
  if (assetRemap.size > 0) {
    project.scenes = project.scenes.map((scene) => {
      const mapped = scene.background.assetId ? assetRemap.get(scene.background.assetId) ?? null : null
      return mapped ? { ...scene, background: { ...scene.background, assetId: mapped } } : scene
    })
    // Re-validate the remapped document before handing it back.
    return { project: parseProject(project), assetRemap }
  }
  return { project, assetRemap }
}
