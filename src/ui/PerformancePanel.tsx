import { usePerformanceStore, type TransitionKind } from '../performance/store'

const KINDS: readonly TransitionKind[] = ['cut', 'crossfade', 'dip']
const KIND_LABEL: Record<TransitionKind, string> = { cut: 'Cut', crossfade: 'X-fade', dip: 'Dip' }

/** Performance row: A/B crossfader, transition arming, blackout and take
 *  status. The fader is the physical A/B control — 0 = A (live), 1 = B. */
export function PerformancePanel() {
  const mix = usePerformanceStore((s) => s.mix)
  const manual = usePerformanceStore((s) => s.manual)
  const blackout = usePerformanceStore((s) => s.blackout)
  const transition = usePerformanceStore((s) => s.transition)
  const pending = usePerformanceStore((s) => s.pending)
  const loading = usePerformanceStore((s) => s.loading)
  const lastError = usePerformanceStore((s) => s.lastError)
  const setFader = usePerformanceStore((s) => s.setFader)
  const setBlackout = usePerformanceStore((s) => s.setBlackout)
  const cancelPending = usePerformanceStore((s) => s.cancelPending)
  const clearError = usePerformanceStore((s) => s.clearError)

  const status = transition
    ? `${transition.kind}… ${Math.round(Math.min(1, mix >= 0.5 || transition.kind !== 'dip' ? mix : mix) * 100)}%`
    : pending
      ? loading ? 'Loading cue…' : 'Cue ready — armed'
      : manual ? 'Manual A/B' : 'Live (A)'

  return (
    <div className="performance-panel" aria-label="Performance switching">
      <div className="scene-actions">
        <span className="transport-readout" title="Deck status">A/B: {status}</span>
        <button aria-pressed={blackout} className={blackout ? 'lock-chip locked' : 'lock-chip'} onClick={() => setBlackout(!blackout)}>Black</button>
        {pending && !transition && <button onClick={cancelPending}>Cancel cue</button>}
      </div>
      <label className="fader-row" title="Crossfader: 0 = A (live deck), 1 = B (cued deck)">
        <span>A</span>
        <input
          type="range"
          aria-label="A/B crossfader"
          min={0}
          max={1}
          step={0.01}
          value={mix}
          onChange={(e) => setFader(Number(e.target.value))}
        />
        <span>B</span>
      </label>
      <div className="scene-actions">
        {KINDS.map((kind) => (
          <button
            key={kind}
            aria-pressed={pending?.kind === kind}
            className={pending?.kind === kind ? 'mode-chip active' : 'mode-chip'}
            title={`Next take uses a ${KIND_LABEL[kind]} transition`}
            onClick={() => {
              clearError()
              const perf = usePerformanceStore.getState()
              const sceneState = { take: perf.take }
              void sceneState
              // Re-arm the current cue (or re-take the loaded scene) with the new kind.
              const scene = perf.pending?.scene ?? perf.loadedScene
              if (scene) perf.take(scene, kind, 'off', perf.pending?.durationBeats ?? 4)
            }}
          >
            {KIND_LABEL[kind]}
          </button>
        ))}
        <select
          aria-label="Quantize for the next launch"
          title="Quantize: launches fire on the beat grid"
          value={usePerformanceStore.getState().armedQuantize}
          onChange={(e) => usePerformanceStore.getState().setArmed(usePerformanceStore.getState().armedKind, e.target.value as 'off' | 'beat' | 'bar' | 'fourBars')}
        >
          <option value="off">Free</option>
          <option value="beat">Beat</option>
          <option value="bar">Bar</option>
          <option value="fourBars">4 bars</option>
        </select>
      </div>
      {lastError && <div className="error" role="alert">{lastError} <button onClick={clearError}>Dismiss</button></div>}
    </div>
  )
}
