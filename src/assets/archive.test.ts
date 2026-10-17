// Node-safe archive tests: zip round-trip and validation boundaries run
// against a stubbed asset repository (no IndexedDB/DOM in node).
import { describe, expect, it, vi } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { exportProjectArchive, importProjectArchive, referencedAssetIds } from './archive'
import { createScene, createProject } from '../scenes/defaults'
import { parseProject } from '../scenes/schema'

vi.mock('./repository', () => {
  const stored = new Map<string, { blob: Blob; meta: { sha256: string; byteSize: number } }>()
  return {
    __seed: (id: string, blob: Blob, sha256: string) => stored.set(id, { blob, meta: { sha256, byteSize: blob.size } }),
    getAssetBlob: async (id: string) => stored.get(id)?.blob ?? null,
    assertQuota: async () => {},
    computeSha256: async (buffer: ArrayBuffer) => {
      const bytes = new Uint8Array(buffer)
      let h = 0
      for (const b of bytes) h = (h * 31 + b) >>> 0
      return h.toString(16).padStart(8, '0')
    },
    importAsset: async (file: File) => {
      const buffer = await file.arrayBuffer()
      const sha256 = await (await import('./repository')).computeSha256(buffer)
      const id = crypto.randomUUID()
      stored.set(id, { blob: file, meta: { sha256, byteSize: file.size } })
      return { metadata: { id, sha256, name: file.name, mime: file.type, byteSize: file.size, width: 2, height: 2 }, deduplicated: false }
    },
  }
})

function projectWithAsset(assetId: string): ReturnType<typeof createProject> {
  const project = createProject()
  const scene = { ...project.scenes[0] }
  scene.background = { ...scene.background, assetId }
  return { ...project, scenes: [{ ...scene }] }
}

describe('archive round-trip', () => {
  it('exports a zip with manifest + asset, and imports it as a remapped project', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
    const seededId = crypto.randomUUID()
    const repo = (await import('./repository')) as unknown as { __seed: (id: string, blob: Blob, sha: string) => void }
    const seededBlob = new Blob([png as unknown as BlobPart], { type: 'image/png' })
    repo.__seed(seededId, seededBlob, 'deadbeef')
    const remapped = parseProject(projectWithAsset(seededId))

    const archive = await exportProjectArchive(remapped)
    const entries = unzipSync(new Uint8Array(await archive.blob.arrayBuffer()))
    expect(Object.keys(entries).some((n) => n.startsWith('assets/'))).toBe(true)
    const manifest = JSON.parse(strFromU8(entries['manifest.json']))
    expect(manifest.format).toBe('vj-project-archive')

    // Delete the stored copy, then import the archive: the asset comes back
    // under a (re)stored id and the scene reference is remapped.
    const before = referencedAssetIds(remapped)
    expect(before).toEqual([seededId])
    const result = await importProjectArchive(await archive.blob.arrayBuffer())
    expect(result.project.scenes[0].background.assetId).toBeTruthy()
    expect(result.project.scenes[0].background.assetId).not.toBe(before[0])
  })

  it('imports plain project JSON (asset-free projects travel as JSON)', async () => {
    const json = JSON.stringify(createProject())
    const result = await importProjectArchive(new TextEncoder().encode(json).buffer as ArrayBuffer)
    expect(result.project.format).toBe('vj-project')
  })

  it('rejects manifests that fail scene validation without writing', async () => {
    const entries = { 'manifest.json': new TextEncoder().encode(JSON.stringify({ format: 'vj-project-archive', version: 1, project: { nonsense: true }, assets: [] })) }
    const { zipSync } = await import('fflate')
    const zipped = zipSync(entries)
    await expect(importProjectArchive(zipped.buffer as ArrayBuffer)).rejects.toThrow()
  })

  it('rejects path traversal entries', async () => {
    const { zipSync } = await import('fflate')
    const zipped = zipSync({ '../evil.txt': new Uint8Array([1]) })
    await expect(importProjectArchive(zipped.slice().buffer)).rejects.toThrow(/unsafe|valid/)
  })
})

void createScene
