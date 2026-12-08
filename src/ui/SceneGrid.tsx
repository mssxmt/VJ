import { useMemo, useState, type DragEvent, type KeyboardEvent } from 'react'
import { useSceneStore, currentProject } from '../scenes/store'
import { usePerformanceStore } from '../performance/store'
import { dispatch } from '../control/commands'
import { formatPattern } from '../hud/format'
import { memoryKey, recallFrom } from '../scenes/memory'
import type { ProjectDocument, SceneDocument } from '../scenes/types'
import { PAD_DRAG_TYPE, SCENE_DRAG_TYPE } from './dragTypes'
import { presetPadLabel } from '../presets/scenes'

/** 4x4 pad grid + bank selector. Pads launch through the armed transition;
 *  Assign mode edits the bank (click assigns the selected library scene,
 *  drag swaps pads, x / Delete clears). Library scenes can be dropped onto a
 *  pad in either mode. */
export function SceneGrid() {
  const status = useSceneStore((s) => s.status)
  const workspace = useSceneStore((s) => s.workspace)
  const selectedSceneId = useSceneStore((s) => s.workspace?.selectedSceneId ?? null)
  const persistSetlist = useSceneStore((s) => s.persistSetlist)
  const currentBank = usePerformanceStore((s) => s.currentBank)
  const setBank = usePerformanceStore((s) => s.setBank)
  const previewing = usePerformanceStore((s) => s.transition !== null || s.pending !== null)
  const cuedId = usePerformanceStore((s) => s.pending?.scene.id ?? null)
  const programId = usePerformanceStore((s) => s.programSceneId)
  // The store refuses a pad edit while a save is in flight (it would be
  // computed from the pre-save bank). Edits are ignored for that moment
  // instead of raising an error; pads stay enabled so keyboard focus holds.
  const busy = useSceneStore((s) => s.busy)
  const memory = useSceneStore((s) => s.memory)
  const resetSceneMemory = useSceneStore((s) => s.resetSceneMemory)
  const [edit, setEdit] = useState(false)
  const [dropSlot, setDropSlot] = useState<number | null>(null)

  // Pads may hold any project's scene; resolve them all in one pass.
  const scenesById = useMemo(() => {
    const map = new Map<string, { scene: SceneDocument; project: ProjectDocument }>()
    if (!workspace) return map
    const active = currentProject(workspace)
    for (const project of [active, ...workspace.projects.filter((p) => p !== active)]) {
      for (const scene of project.scenes) if (!map.has(scene.id)) map.set(scene.id, { scene, project })
    }
    return map
  }, [workspace])

  if (status !== 'ready' || !workspace) return null
  const project = currentProject(workspace)
  const bank = workspace.setlist.banks[currentBank]
  // A launched scene from another project never becomes this project's
  // activeSceneId, so the program's committed scene marks it instead.
  const playingId = programId && !project.scenes.some((s) => s.id === programId) ? programId : project.activeSceneId
  const filled = bank.filter((id) => id !== null).length

  const writeBank = (next: (string | null)[]) => {
    if (busy) return
    const banks = workspace.setlist.banks.map((b, i) => (i === currentBank ? next : [...b]))
    void persistSetlist(banks)
  }
  const assign = (slot: number, sceneId: string | null) => {
    if (bank[slot] === sceneId) return
    const next = [...bank]
    next[slot] = sceneId
    writeBank(next)
  }
  const swap = (from: number, to: number) => {
    if (from === to) return
    const next = [...bank]
    ;[next[from], next[to]] = [next[to], next[from]]
    writeBank(next)
  }
  const clearBank = () => {
    if (filled > 0 && window.confirm(`Clear all ${filled} pad${filled === 1 ? '' : 's'} in bank ${currentBank + 1}?`)) {
      writeBank(new Array<string | null>(16).fill(null))
    }
  }
  /** Fill the empty pads with this project's scenes not already on the bank. */
  const fillBank = () => {
    const onBank = new Set(bank)
    const queue = project.scenes.filter((scene) => !onBank.has(scene.id)).map((scene) => scene.id)
    writeBank(bank.map((id) => id ?? queue.shift() ?? null))
  }

  const padAction = (slot: number) => {
    if (edit) {
      assign(slot, selectedSceneId)
      return
    }
    if (bank[slot]) dispatch({ type: 'slot.launch', bank: currentBank, slot }, 'ui')
  }
  const onPadKey = (event: KeyboardEvent, slot: number) => {
    if (edit && (event.key === 'Delete' || event.key === 'Backspace') && bank[slot]) {
      event.preventDefault()
      assign(slot, null)
    }
  }

  const accepts = (event: DragEvent) =>
    !busy && (event.dataTransfer.types.includes(SCENE_DRAG_TYPE) || (edit && event.dataTransfer.types.includes(PAD_DRAG_TYPE)))
  const onDragOver = (event: DragEvent, slot: number) => {
    if (!accepts(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = event.dataTransfer.types.includes(PAD_DRAG_TYPE) ? 'move' : 'copy'
    if (dropSlot !== slot) setDropSlot(slot)
  }
  const onDrop = (event: DragEvent, slot: number) => {
    setDropSlot(null)
    if (!accepts(event)) return
    event.preventDefault()
    const pad = event.dataTransfer.getData(PAD_DRAG_TYPE)
    if (pad !== '') {
      const from = Number(pad)
      if (Number.isInteger(from) && from >= 0 && from < 16) swap(from, slot)
      return
    }
    const sceneId = event.dataTransfer.getData(SCENE_DRAG_TYPE)
    if (scenesById.has(sceneId)) assign(slot, sceneId)
  }

  return (
    <div className="scene-grid" aria-label="Scene pads">
      <div className="scene-toolbar">
        <button title="Previous bank ([)" onClick={() => setBank((currentBank + 15) % 16)}>‹</button>
        <span className="transport-readout" title={`Bank ${currentBank + 1} of 16 · ${filled}/16 pads assigned`}>BANK {currentBank + 1}</span>
        <button title="Next bank (])" onClick={() => setBank((currentBank + 1) % 16)}>›</button>
        <button
          aria-pressed={edit}
          className={edit ? 'mode-chip active' : 'mode-chip'}
          title="Assign mode: click a pad to put the library's selected scene on it, drag pads to swap, × or Delete clears"
          onClick={() => setEdit((v) => !v)}
        >{edit ? 'Assigning' : 'Assign'}</button>
        {edit && (
          <>
            <button disabled={busy || filled === 16} title="Fill empty pads with this project's scenes not yet on the bank" onClick={fillBank}>Fill</button>
            <button disabled={busy || filled === 0} title="Remove every scene from this bank" onClick={clearBank}>Clear</button>
          </>
        )}
        {previewing && <span className="transport-readout" role="status">cue…</span>}
      </div>
      <div className={`pads ${edit ? 'edit' : ''}`}>
        {bank.map((sceneId, slot) => {
          const entry = sceneId ? scenesById.get(sceneId) : undefined
          const scene = entry?.scene
          const foreign = entry && entry.project.id !== project.id ? entry.project.name : null
          const edited = !!entry && Object.hasOwn(memory, memoryKey(entry.project.id, entry.scene.id))
          // What the pad launches: the pattern and colors it shows match it.
          const shown = entry ? recallFrom(memory, entry.project.id, entry.scene) : undefined
          const where = foreign ? ` (from ${foreign})` : ''
          return (
            <div
              key={slot}
              className={`pad-cell ${dropSlot === slot ? 'drop' : ''}`}
              onDragOver={(event) => onDragOver(event, slot)}
              onDragLeave={() => setDropSlot((current) => (current === slot ? null : current))}
              onDrop={(event) => onDrop(event, slot)}
            >
              <button
                className={`pad ${sceneId === playingId ? 'playing' : ''} ${scene && sceneId === cuedId ? 'cued' : ''} ${scene ? '' : 'empty'}`}
                disabled={!edit && !scene}
                draggable={edit && !!scene}
                onDragStart={(event) => {
                  event.dataTransfer.setData(PAD_DRAG_TYPE, String(slot))
                  event.dataTransfer.effectAllowed = 'move'
                }}
                onDragEnd={() => setDropSlot(null)}
                title={scene
                  ? edit
                    ? `${scene.name}${where} — click to replace with the selected scene, drag to swap, Delete to clear`
                    : `${scene.name}${where} — launch (pad ${slot + 1}${slot < 9 ? `, key ${slot + 1}` : ''})`
                  : edit ? 'Empty pad — click to assign the selected scene' : 'Empty pad'}
                onClick={() => padAction(slot)}
                onKeyDown={(event) => onPadKey(event, slot)}
              >
                <span className="pad-name">{scene ? presetPadLabel(scene) ?? scene.name : '—'}</span>
                {shown && (
                  <small className="pad-meta">
                    {formatPattern(shown.values['machine.pattern'] ?? 0)}{foreign && <span title={foreign}> · ext</span>}
                    {edited && <span className="pad-edited" title="Comes back with its live tweaks — ↺ in Assign mode or Reset edits in the library returns it to the saved version"> · MOD</span>}
                  </small>
                )}
                {shown && (
                  <span
                    className="pad-strip"
                    aria-hidden="true"
                    style={{ background: `linear-gradient(90deg, ${shown.palette.main} 0 34%, ${shown.palette.accent} 34% 67%, ${shown.palette.emission} 67%)` }}
                  />
                )}
                {slot < 9 && <small className="pad-key">{slot + 1}</small>}
              </button>
              {edit && edited && entry && (
                <button
                  className="pad-reset"
                  aria-label={`Reset live tweaks of pad ${slot + 1} (${entry.scene.name})`}
                  title="Forget the live tweaks: back to the saved version"
                  onClick={() => resetSceneMemory(entry.project.id, entry.scene.id)}
                >↺</button>
              )}
              {edit && scene && (
                <button className="pad-clear" disabled={busy} aria-label={`Clear pad ${slot + 1} (${scene.name})`} title="Clear pad" onClick={() => assign(slot, null)}>×</button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
