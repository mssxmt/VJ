import { useSceneStore } from '../scenes/store'
import { useParamStore } from '../control/store'
import { usePerformanceStore } from '../performance/store'
import { useDirectorStore } from '../performance/director'
import { heldParams, useHoldStore } from '../control/holds'

/** Automation surface: three independent assists + manual-hold controls. */
export function AutomationEditor() {
  const status = useSceneStore((s) => s.status)
  const motion = useParamStore((s) => s.values['auto.master'] > 0.5)
  const variation = useParamStore((s) => s.values['auto.variation'] > 0.5)
  const director = useParamStore((s) => s.values['auto.director'] > 0.5)
  const holds = useHoldStore((s) => s.holds.size)
  const holdMode = useHoldStore((s) => s.mode)
  const previewing = usePerformanceStore((s) => s.transition !== null || s.pending !== null)
  const directorPaused = useDirectorStore((s) => s.paused)
  if (status !== 'ready') return null
  const set = (id: string, on: boolean) => useParamStore.getState().setParam(id, on ? 1 : 0)

  return (
    <details className="automation-panel">
      <summary>Automation — motion · variation · director <small>(manual holds protected)</small></summary>
      <div className="scene-actions">
        <button aria-pressed={motion} className={motion ? 'mode-chip active' : 'mode-chip'}
          title="LFO + audio modulation on continuous params (routes: Auto Machine/Effects/Camera)"
          onClick={() => set('auto.master', !motion)}>Motion</button>
        <button aria-pressed={variation} className={variation ? 'mode-chip active' : 'mode-chip'}
          title={`Structural variation of the playing scene every ${Math.round(useParamStore.getState().values['auto.variationBars'])} bars (locks respected)`}
          onClick={() => set('auto.variation', !variation)}>Variation</button>
        <button aria-pressed={director} className={director ? 'mode-chip active' : 'mode-chip'}
          title={`Advance scenes every ${Math.round(useParamStore.getState().values['auto.directorBars'])} bars; manual launches pause it`}
          onClick={() => set('auto.director', !director)}>Director</button>
        {director && directorPaused && (
          <button className="lock-chip locked" title="A manual launch paused the Director" onClick={() => useDirectorStore.getState().resume()}>Paused — Resume</button>
        )}
      </div>
      <div className="scene-actions">
        <span className="transport-readout" title="Performer-grabbed params ignore automation until released. FX/motion holds survive scene switches; scene framing (camera) and structure re-anchor with each scene.">
          Holds: {holds}
        </span>
        <button aria-pressed={holdMode === 'latch'} className={holdMode === 'latch' ? 'mode-chip active' : 'mode-chip'}
          title="Latch: a grabbed param stays manual until Release or scene switch"
          onClick={() => useHoldStore.getState().setMode('latch')}>Latch</button>
        <button aria-pressed={holdMode === 'timed'} className={holdMode === 'timed' ? 'mode-chip active' : 'mode-chip'}
          title="Timed: 2s after the last grab, the param blends back to automation"
          onClick={() => useHoldStore.getState().setMode('timed')}>Timed</button>
        <button disabled={holds === 0} onClick={() => useHoldStore.getState().release()}>Release all</button>
      </div>
      {previewing && <small className="scene-help">take in flight…</small>}
      <small className="scene-help">Grabbable list: {heldParams().slice(0, 6).join(', ') || 'none'}</small>
    </details>
  )
}
