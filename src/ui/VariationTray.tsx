import { useState } from 'react'
import { useSceneStore } from '../scenes/store'
import { candidateSummary } from '../scenes/randomize'
import { LOCK_DOMAINS } from '../scenes/randomize'
import type { LockDomain } from '../scenes/types'

const MODES = [
  { id: 'variation', label: 'Variation', hint: 'Same world, new seeds & motion' },
  { id: 'remix', label: 'Remix', hint: 'Re-combine unlocked domains' },
  { id: 'newWorld', label: 'New world', hint: 'Full re-roll of unlocked domains' },
] as const

type ModeId = (typeof MODES)[number]['id']

const DOMAIN_LABELS: Record<LockDomain, string> = {
  object: '物体', motion: '動き', palette: '色', background: '背景',
  lighting: '照明', fx: 'FX', layers: 'レイヤー',
}

/** Variation tray: lock-domains + intensity live on the Draft policy;
 *  candidates are document snapshots — Try previews full-size on the
 *  program, Keep saves the candidate as its own scene. */
export function VariationTray() {
  const draft = useSceneStore((s) => s.draft)
  const status = useSceneStore((s) => s.status)
  const busy = useSceneStore((s) => s.busy)
  const error = useSceneStore((s) => s.error)
  const candidates = useSceneStore((s) => s.candidates)
  const previewingCandidate = useSceneStore((s) => s.previewingCandidate)
  const setDraftRandomization = useSceneStore((s) => s.setDraftRandomization)
  const randomizeDraft = useSceneStore((s) => s.randomizeDraft)
  const rollVariations = useSceneStore((s) => s.rollVariations)
  const clearCandidates = useSceneStore((s) => s.clearCandidates)
  const tryCandidate = useSceneStore((s) => s.tryCandidate)
  const keepCandidate = useSceneStore((s) => s.keepCandidate)
  const revertCandidatePreview = useSceneStore((s) => s.revertCandidatePreview)
  const clearError = useSceneStore((s) => s.clearError)
  const [mode, setMode] = useState<ModeId>('variation')
  const disabled = status !== 'ready' || busy || !draft
  if (!draft) return null
  const policy = draft.randomization
  const locked = new Set(policy.lockedDomains)

  return (
    <details className="variation-tray">
      <summary>Variation — randomize with locks <small>(Draft)</small></summary>
      <fieldset disabled={disabled}>
        <div className="scene-actions" role="radiogroup" aria-label="Randomize mode">
          {MODES.map((entry) => (
            <button
              key={entry.id}
              aria-pressed={mode === entry.id}
              className={mode === entry.id ? 'mode-chip active' : 'mode-chip'}
              title={entry.hint}
              disabled={disabled}
              onClick={() => { clearError(); setMode(entry.id) }}
            >
              {entry.label}
            </button>
          ))}
          <button
            disabled={disabled}
            title={`Apply one ${mode} to the Draft`}
            onClick={() => { clearError(); randomizeDraft(mode) }}
          >
            Roll
          </button>
          <button
            disabled={disabled}
            title="Generate 8 candidates to compare — Try previews full-size, Keep saves as a new scene"
            onClick={() => { clearError(); rollVariations(mode) }}
          >
            8 candidates
          </button>
        </div>
        <div className="scene-actions">
          {LOCK_DOMAINS.map((domain) => (
            <button
              key={domain}
              aria-pressed={locked.has(domain)}
              className={locked.has(domain) ? 'lock-chip locked' : 'lock-chip'}
              title={locked.has(domain) ? `${DOMAIN_LABELS[domain]} locked — randomize keeps it` : `${DOMAIN_LABELS[domain]} unlocked`}
              disabled={disabled}
              onClick={() => {
                const next = locked.has(domain)
                  ? policy.lockedDomains.filter((d) => d !== domain)
                  : [...policy.lockedDomains, domain]
                setDraftRandomization({ lockedDomains: next })
              }}
            >
              {locked.has(domain) ? '🔒' : '🔓'}{DOMAIN_LABELS[domain]}
            </button>
          ))}
        </div>
        <label className="world-number" title="0 = no change, 1 = full re-roll">
          <span>強度</span>
          <input
            type="range"
            aria-label="Randomize intensity"
            min={0}
            max={1}
            step={0.05}
            value={policy.intensity}
            disabled={disabled}
            onChange={(e) => setDraftRandomization({ intensity: Number(e.target.value) })}
          />
        </label>
        {error && <div className="error" role="alert">{error}</div>}
        {candidates && (
          <div className="candidate-list">
            {candidates.map((candidate, index) => (
              <div key={candidate.seed} className="candidate-row">
                <span className="candidate-summary">{candidateSummary(draft, candidate.scene)}</span>
                <span className="scene-actions">
                  <button disabled={disabled} onClick={() => tryCandidate(index)}>Try</button>
                  <button disabled={disabled} onClick={() => void keepCandidate(index)}>Keep</button>
                </span>
              </div>
            ))}
            <div className="scene-actions">
              {previewingCandidate && <button disabled={disabled} onClick={revertCandidatePreview}>Revert preview</button>}
              <button disabled={disabled} onClick={clearCandidates}>Close candidates</button>
            </div>
          </div>
        )}
        <small className="scene-help">Buttons apply to the Draft (one Undo reverts). Candidates preview on the program output — static thumbnails arrive with the second deck.</small>
      </fieldset>
    </details>
  )
}
