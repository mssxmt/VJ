// Render quality state: the chosen tier (persisted), the effective canvas DPR
// the ResolutionManager computed, live frame-rate telemetry for the panel,
// and the GPU-context lifecycle. Display-rate fields are published at a few
// Hz — never per frame — so the React panel does not re-render at 60 fps.
import { create } from 'zustand'
import { QUALITY_TIERS, type QualityTier } from './quality'

const STORAGE_KEY = 'vj.quality.v1'

function loadTier(): QualityTier {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (raw && (QUALITY_TIERS as readonly string[]).includes(raw)) return raw as QualityTier
  } catch {
    // Storage can be unavailable (privacy mode); the default is fine.
  }
  return 'auto'
}

export interface QualityState {
  tier: QualityTier
  /** Canvas DPR applied to the R3F root (budgeted, not raw devicePixelRatio). */
  dpr: number
  /** Drawing-buffer size the decks render at. */
  renderSize: [number, number]
  /** Deck MSAA samples for the current buffer size. */
  samples: number
  fps: number
  contextLost: boolean
  /** Bumps on every webglcontextrestored — GPU-side caches rebuild on it. */
  contextEpoch: number
  setTier: (tier: QualityTier) => void
}

export const useQualityStore = create<QualityState>((set) => ({
  tier: loadTier(),
  dpr: 1,
  renderSize: [0, 0],
  samples: 0,
  fps: 0,
  contextLost: false,
  contextEpoch: 0,
  setTier: (tier) => {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, tier)
    } catch {
      // Non-persistent session is acceptable.
    }
    set({ tier })
  },
}))
