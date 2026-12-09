import { useRef, useState, type ChangeEvent } from 'react'
import { useSceneStore } from '../scenes/store'
import { memoryKey } from '../scenes/memory'
import { dispatch } from '../control/commands'
import { MAX_IMPORT_BYTES } from '../scenes/schema'
import { SCENE_DRAG_TYPE } from './dragTypes'
import { isReadOnlyScene } from '../presets'
import { PRESET_COUNT } from '../presets/scenes'

function confirmDiscard(): boolean {
  return !useSceneStore.getState().dirty
    || window.confirm('Discard the unsaved Draft? Saved scenes and Live output will not change.')
}

export function SceneLibrary() {
  const state = useSceneStore()
  const [query, setQuery] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [readingFile, setReadingFile] = useState(false)
  const [tagsEditing, setTagsEditing] = useState(false)
  const [tagsText, setTagsText] = useState('')
  const importInput = useRef<HTMLInputElement>(null)
  const project = state.workspace?.projects.find((item) => item.id === state.workspace?.activeProjectId)
  const draft = state.draft
  const selected = project?.scenes.find((scene) => scene.id === state.workspace?.selectedSceneId)
  const readOnly = !!project && !!selected && isReadOnlyScene(project, selected.id)
  const playing = project?.scenes.find((scene) => scene.id === project.activeSceneId)
  const unavailable = state.status !== 'ready' || state.busy || readingFile || !!state.pendingRecovery
  const search = query.trim().toLocaleLowerCase()
  const allMatches = project?.scenes.filter((scene) => (
    (!favoritesOnly || scene.favorite)
    && (!search || `${scene.name} ${scene.tags.join(' ')}`.toLocaleLowerCase().includes(search))
  )) ?? []
  // DOM cap: with 1000 scenes every keystroke would build 1000 rows — slice
  // the visible page and surface the full count instead. Never below the
  // shipped preset count, so the presets project lists whole unsearched.
  const RENDER_CAP = Math.max(200, PRESET_COUNT)
  const scenes = allMatches.slice(0, RENDER_CAP)

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setFileError(null)
    if (file.size > MAX_IMPORT_BYTES) {
      setFileError('Project import is limited to 10 MiB.')
      return
    }
    setReadingFile(true)
    try {
      const json = await file.text()
      if (confirmDiscard()) await useSceneStore.getState().importProject(json, true)
    } catch (error) {
      setFileError(`Import failed: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setReadingFile(false)
    }
  }

  const exportFile = () => {
    if (state.dirty && !window.confirm('Export includes saved scenes only, not the unsaved Draft. Export anyway?')) return
    setFileError(null)
    let url: string | undefined
    try {
      const json = state.exportProject()
      url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `${(project?.name ?? 'project').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 100) || 'project'}.json`
      document.body.append(link)
      try {
        link.click()
      } finally {
        link.remove()
      }
    } catch (error) {
      setFileError(`Export failed: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      if (url) {
        const downloadUrl = url
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000)
      }
    }
  }

  const exportZip = async () => {
    if (state.dirty && !window.confirm('Archive export includes saved scenes + referenced media. Export anyway?')) return
    setFileError(null)
    try {
      const { filename, blob } = await state.exportArchive()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (error) {
      setFileError(`Archive failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  return (
    <section className="scene-library" aria-label="Scene library" aria-busy={state.busy || readingFile}>
      <div className="scene-toolbar">
        <strong>Scenes</strong>
        <label className="scene-project">
          <span className="sr-only">Project</span>
          <select
            value={project?.id ?? ''}
            disabled={unavailable}
            onChange={(event) => {
              if (confirmDiscard()) state.selectProject(event.target.value, true)
            }}
          >
            {!project && <option value="">Loading library…</option>}
            {state.workspace?.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <button disabled={unavailable} onClick={() => importInput.current?.click()}>Import</button>
        <button disabled={unavailable || !project} onClick={exportFile}>Export</button>
        <button disabled={unavailable || !project} onClick={() => void exportZip()}>Zip</button>
        <input ref={importInput} type="file" accept=".json,application/json,.zip,application/zip" hidden aria-label="Import project JSON" onChange={importFile} />
      </div>
      {state.status === 'loading' && <div role="status">Loading saved scenes… Live controls remain available.</div>}
      {state.status === 'error' && <button disabled={state.busy} onClick={() => void state.initialize()}>Retry library</button>}
      {(state.error || fileError) && (
        <div className="error" role="alert">
          {state.error && <div>{state.error}</div>}
          {fileError && <div>{fileError}</div>}
          <button onClick={() => { state.clearError(); setFileError(null) }}>Dismiss error</button>
        </div>
      )}
      {state.pendingRecovery && (
        <div className="scene-recovery" role="status">
          <div>Recover unsaved Draft “{state.pendingRecovery.scene.name}”?</div>
          <div className="scene-actions">
            <button disabled={state.busy} onClick={state.restoreRecovery}>Restore Draft</button>
            <button disabled={state.busy} onClick={state.discardRecovery}>Discard recovery</button>
          </div>
          <small>Restoring does not change Live output.</small>
        </div>
      )}
      {project && (
        <>
          <div className="scene-output" role="status">
            {state.previewing ? 'Preview: Draft applied to Live' : `Playing: ${playing?.name ?? 'Live'}`}
            {state.busy && ' · Saving…'}{readingFile && ' · Reading JSON…'}
          </div>
          <div className="scene-toolbar">
            <input type="search" aria-label="Search scene names and tags" placeholder="Search names / tags" value={query} onChange={(event) => setQuery(event.target.value)} />
            <label className="scene-check"><input type="checkbox" checked={favoritesOnly} onChange={(event) => setFavoritesOnly(event.target.checked)} />Favorites</label>
          </div>
          <ul className="scene-list" aria-label="Saved scenes">
            {scenes.map((scene) => (
              <li
                key={scene.id}
                draggable={!unavailable}
                title="Drag onto a pad to assign"
                onDragStart={(event) => {
                  event.dataTransfer.setData(SCENE_DRAG_TYPE, scene.id)
                  event.dataTransfer.setData('text/plain', scene.name)
                  event.dataTransfer.effectAllowed = 'copy'
                }}
              >
                <button
                  className={selected?.id === scene.id ? 'scene-select selected' : 'scene-select'}
                  aria-pressed={selected?.id === scene.id}
                  disabled={unavailable}
                  onClick={() => {
                    if (selected?.id !== scene.id && confirmDiscard()) state.selectScene(scene.id, true)
                  }}
                >
                  <span className="scene-name">{scene.name}</span>
                  <small>{scene.favorite && 'Favorite · '}{!state.previewing && project.activeSceneId === scene.id ? 'Playing' : 'Saved'}{Object.hasOwn(state.memory, memoryKey(project.id, scene.id)) ? ' · Edited live' : ''}{selected?.id === scene.id && state.dirty ? ' · Draft*' : ''}</small>
                </button>
                <button disabled={unavailable} aria-label={`Play / Cut ${scene.name}`} title="Apply scene to Live (with its live tweaks, if it left the program edited); keep Draft edits" onClick={() => dispatch({ type: 'scene.launch', sceneId: scene.id }, 'ui')}>Cut</button>
              </li>
            ))}
            {allMatches.length > RENDER_CAP && <li className="scene-empty">…showing {RENDER_CAP} of {allMatches.length} — refine the search</li>}
            {allMatches.length === 0 && <li className="scene-empty">No matching scenes.</li>}
          </ul>
          <div className="scene-actions">
            <button disabled={unavailable} onClick={() => { if (confirmDiscard()) void state.createScene(true) }}>New from live</button>
            <button disabled={unavailable || !selected} onClick={() => { if (selected && confirmDiscard()) void state.duplicateScene(selected.id, true) }}>Duplicate saved</button>
            <button disabled={unavailable || !state.deletedScene} onClick={() => void state.restoreDeleted()}>Undo delete</button>
            <button
              disabled={!selected || !Object.hasOwn(state.memory, memoryKey(project.id, selected.id))}
              title="The selected scene comes back with the tweaks it had when it left the program. Reset returns it to the saved version."
              onClick={() => { if (selected) state.resetSceneMemory(project.id, selected.id) }}
            >Reset edits</button>
          </div>
          {draft && (
            <details className="scene-editor">
              <summary>Draft: {draft.name} <span className={state.dirty ? 'scene-dirty' : ''}>{state.dirty ? '· Unsaved' : '· Saved'}</span></summary>
              <fieldset disabled={unavailable}>
                <label className="scene-field">Name
                  <input aria-label="Draft scene name" value={draft.name} maxLength={120} onFocus={state.beginEdit} onChange={(event) => state.updateDraft({ name: event.target.value })} onBlur={state.endEdit} />
                </label>
                <label className="scene-field">Tags
                  <input
                    aria-label="Draft scene tags, comma separated"
                    placeholder="Comma-separated tags"
                    value={tagsEditing ? tagsText : draft.tags.join(', ')}
                    maxLength={1000}
                    onFocus={() => {
                      setTagsText(draft.tags.join(', '))
                      setTagsEditing(true)
                      state.beginEdit()
                    }}
                    onChange={(event) => {
                      setTagsText(event.target.value)
                      state.updateDraft({ tags: event.target.value.split(',').map((tag) => tag.trim()).filter(Boolean) })
                    }}
                    onBlur={() => {
                      setTagsEditing(false)
                      state.endEdit()
                    }}
                  />
                </label>
                <label className="scene-check"><input type="checkbox" checked={draft.favorite} onChange={(event) => state.updateDraft({ favorite: event.target.checked })} />Favorite</label>
                <div className="scene-actions">
                  <button disabled={!state.dirty || readOnly} title={readOnly ? 'Shipped presets are read-only — Save as… keeps your edits as a new scene' : undefined} onClick={() => void state.save()}>Save Draft</button>
                  <button onClick={() => {
                    const name = window.prompt('Save Draft as a new scene:', `${draft.name} copy`)
                    if (name !== null) void state.saveAs(name)
                  }}>Save as…</button>
                  <button disabled={state.past.length === 0} onClick={state.undo}>Undo</button>
                  <button disabled={state.future.length === 0} onClick={state.redo}>Redo</button>
                </div>
                <div className="scene-actions">
                  <button onClick={state.previewDraft}>Preview draft</button>
                  <button onClick={() => {
                    if (!state.dirty || window.confirm('Replace Draft parameters with Live base values? You can Undo this capture.')) state.captureLive()
                  }}>Capture live</button>
                  <button
                    disabled={!selected || selected.id === project.activeSceneId || readOnly}
                    title={readOnly ? 'Shipped presets cannot be deleted' : selected?.id === project.activeSceneId ? 'Cut another saved scene before deleting this playing scene' : 'Delete saved scene; Undo delete is available'}
                    onClick={() => {
                      if (selected && window.confirm(`Delete saved scene “${selected.name}”${state.dirty ? ' and discard its unsaved Draft' : ''}?`)) void state.deleteScene(selected.id, true)
                    }}
                  >Delete</button>
                </div>
                {selected?.id === project.activeSceneId && <small>Playing scene protected: Cut another scene before deleting.</small>}
                {readOnly && <small>Shipped preset: Save as… keeps your edits as your own scene.</small>}
              </fieldset>
            </details>
          )}
        </>
      )}
      <div className="scene-control-mode" role="group" aria-label="Parameter control destination">
        <button aria-pressed={state.controlMode === 'live'} onClick={() => state.setControlMode('live')}>Live controls</button>
        <button aria-pressed={state.controlMode === 'draft'} disabled={unavailable || !draft} onClick={() => state.setControlMode('draft')}>Draft controls</button>
      </div>
      <p className="scene-help">Save writes Draft, never Live or transient LFO values. Preview / Cut changes output. MIDI, keys and global controls always change Live.</p>
    </section>
  )
}
