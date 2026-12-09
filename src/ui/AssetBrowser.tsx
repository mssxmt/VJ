import { useEffect, useRef, useState } from 'react'
import { getAssetBlob, importAsset, listAssets, deleteAsset, assertQuota } from '../assets/repository'
import { useSceneStore } from '../scenes/store'
import { memoryUsesAsset } from '../scenes/memory'
import type { AssetMetadata } from '../assets/types'

/** Media library: import user images/videos (decode-verified), preview them,
 *  assign to the Draft background, and control video playback permission. */
export function AssetBrowser() {
  const [assets, setAssets] = useState<AssetMetadata[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [urls, setUrls] = useState<Map<string, string>>(new Map())
  const draft = useSceneStore((s) => s.draft)
  const fileInput = useRef<HTMLInputElement>(null)

  const refresh = () => { listAssets().then(setAssets).catch(() => {}) }
  useEffect(refresh, [])

  // Object URLs for previews (images only; videos preview via poster frame).
  useEffect(() => {
    let cancelled = false
    const next = new Map<string, string>()
    Promise.all(assets.map(async (asset) => {
      if (asset.mime.startsWith('image/')) {
        const blob = await getAssetBlob(asset.id)
        if (blob) next.set(asset.id, URL.createObjectURL(blob))
      }
    })).then(() => {
      if (cancelled) { next.forEach((url) => URL.revokeObjectURL(url)); return }
      setUrls((old) => { old.forEach((url, key) => { if (!next.has(key)) URL.revokeObjectURL(url) }); return next })
    })
    return () => { cancelled = true }
  }, [assets])

  const pick = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    setError(null)
    setBusy(true)
    try {
      await assertQuota(file.size)
      const { metadata, deduplicated } = await importAsset(file)
      setError(deduplicated ? `"${metadata.name}" already in the library (same content)` : null)
      refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const assign = (asset: AssetMetadata) => {
    if (!draft) return
    const kind = asset.mime.startsWith('video/') ? 7 : 6
    // Both halves go on the DRAFT so Save persists the pair together.
    useSceneStore.getState().setDraftLook({ background: { ...draft.background, assetId: asset.id } })
    useSceneStore.getState().setDraftParam('background.kind', kind)
  }

  const remove = async (asset: AssetMetadata) => {
    setError(null)
    const state = useSceneStore.getState()
    if (state.workspace && state.status === 'ready') {
      const referenced = state.workspace.projects.some((project) =>
        project.scenes.some((scene) => scene.background.assetId === asset.id))
      if (referenced) {
        setError(`"${asset.name}" is used by a scene — clear the background asset first`)
        return
      }
      // A remembered scene would come back with a missing background.
      if (memoryUsesAsset(state.memory, asset.id)) {
        setError(`"${asset.name}" is in a scene's live edits — Reset edits on that scene first`)
        return
      }
    }
    await deleteAsset(asset.id)
    refresh()
  }

  return (
    <details className="asset-browser">
      <summary>Media — images & videos <small>(decode-verified)</small></summary>
      <div className="scene-actions">
        <button disabled={busy} onClick={() => fileInput.current?.click()}>Import media…</button>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime" hidden
          onChange={(e) => { void pick(e.target.files); e.target.value = '' }} />
        <button onClick={() => { void (async () => {
          // Enable media playback: one explicit gesture unlocks video elements
          // created later this session (browsers gate autoplay on it).
          try { const v = document.createElement('video'); v.muted = true; await v.play(); v.pause() } catch { /* expected without a source */ }
          setError('Media playback enabled for this session')
        })() }}>Enable playback</button>
      </div>
      {error && <div className="error" role="alert">{error} <button onClick={() => setError(null)}>Dismiss</button></div>}
      <ul className="asset-list">
        {assets.map((asset) => (
          <li key={asset.id} className={`asset-row ${draft?.background.assetId === asset.id ? 'assigned' : ''}`}>
            {urls.get(asset.id) && <img className="asset-thumb" src={urls.get(asset.id)} alt="" width={44} height={26} />}
            <span className="asset-name" title={`${asset.name} · ${asset.width}x${asset.height}${asset.duration ? ` · ${Math.round(asset.duration)}s` : ''} · ${Math.round(asset.byteSize / 1024)}KB`}>
              {asset.name}
            </span>
            <span className="asset-kind">{asset.mime.startsWith('video/') ? 'video' : 'image'}</span>
            <button title="Assign to the Draft background (Preview to see)" onClick={() => assign(asset)}>Use</button>
            <button title="Delete (blocked while a scene references it)" onClick={() => void remove(asset)}>×</button>
          </li>
        ))}
        {assets.length === 0 && <li className="scene-empty">No media yet — import an image or video.</li>}
      </ul>
      <small className="scene-help">Limits: images 20MB / 8192px; videos 250MB / 1080p / 120s. Videos play muted — analysis audio stays your input source.</small>
    </details>
  )
}
