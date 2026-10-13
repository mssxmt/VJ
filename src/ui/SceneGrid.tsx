import { useState } from 'react'
import { useSceneStore, currentProject } from '../scenes/store'
import { usePerformanceStore } from '../performance/store'
import { dispatch } from '../control/commands'

/** 4x4 pad grid + bank selector. Edit mode assigns the selected library
 *  scene to a pad; normal mode launches through the armed transition. */
export function SceneGrid() {
  const status = useSceneStore((s) => s.status)
  const workspace = useSceneStore((s) => s.workspace)
  const selectedSceneId = useSceneStore((s) => s.workspace?.selectedSceneId ?? null)
  const persistSetlist = useSceneStore((s) => s.persistSetlist)
  const currentBank = usePerformanceStore((s) => s.currentBank)
  const setBank = usePerformanceStore((s) => s.setBank)
  const previewing = usePerformanceStore((s) => s.transition !== null || s.pending !== null)
  const [edit, setEdit] = useState(false)

  if (status !== 'ready' || !workspace) return null
  const project = currentProject(workspace)
  const bank = workspace.setlist.banks[currentBank]
  const playingId = project.activeSceneId

  const assign = (slot: number, sceneId: string | null) => {
    const banks = workspace.setlist.banks.map((b) => [...b])
    banks[currentBank][slot] = sceneId
    void persistSetlist(banks)
  }

  const padAction = (slot: number) => {
    const sceneId = bank[slot]
    if (edit) {
      assign(slot, selectedSceneId)
      return
    }
    if (!sceneId) return
    dispatch({ type: 'slot.launch', bank: currentBank, slot }, 'ui')
  }

  return (
    <div className="scene-grid" aria-label="Scene pads">
      <div className="scene-toolbar">
        <button title="Previous bank ([)" onClick={() => setBank((currentBank + 15) % 16)}>‹</button>
        <span className="transport-readout" title={`Bank ${currentBank + 1} of 16`}>BANK {currentBank + 1}</span>
        <button title="Next bank (])" onClick={() => setBank((currentBank + 1) % 16)}>›</button>
        <button
          aria-pressed={edit}
          className={edit ? 'mode-chip active' : 'mode-chip'}
          title="Edit: clicking a pad assigns the scene selected in the library"
          onClick={() => setEdit((v) => !v)}
        >{edit ? 'Assigning' : 'Assign'}</button>
        {previewing && <span className="transport-readout" role="status">cue…</span>}
      </div>
      <div className={`pads ${edit ? 'edit' : ''}`}>
        {bank.map((sceneId, slot) => {
          const scene = project.scenes.find((s) => s.id === sceneId)
          return (
            <button
              key={slot}
              className={`pad ${sceneId === playingId ? 'playing' : ''} ${sceneId ? '' : 'empty'}`}
              disabled={!edit && !sceneId}
              title={scene ? `${scene.name} — launch (pad ${slot + 1}${slot < 9 ? `, key ${slot + 1}` : ''})` : 'Empty pad'}
              onClick={() => padAction(slot)}
            >
              <span className="pad-name">{scene?.name ?? '—'}</span>
              {slot < 9 && <small className="pad-key">{slot + 1}</small>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
