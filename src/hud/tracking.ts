// Per-deck HUD tracking registry (same pattern as machine/orientation).
// The deck's MachineObject publishes up to MAX_TRACKED (src/control/params)
// copy-0 parts after each structural regenerate — as proxy Object3Ds whose
// matrix mirrors the part's instance (the renderer is instanced) — and the
// deck's HudLayer projects their world positions per frame. Not React state on purpose —
// this crosses the R3F/DOM boundary every frame.
import type * as THREE from 'three'

export interface TrackedPart {
  /** Follows the tracked instance; its world position is the part's. */
  object: THREE.Object3D
  partId: number
  band: number
  /** Copy-0 flat index — lets MachineObject stamp pose switches per part. */
  flatIndex: number
  /** Convulsion event counter at this part's last pose switch. HudLayer
   *  re-acquires ONLY the slot whose target actually moved (a global
   *  re-acquire strobed every bracket on every beat). */
  poseStamp: number
}

export interface HudTracking {
  parts: TrackedPart[]
  /** Bumped on every regenerate so the HUD re-acquires all targets. */
  generation: number
}

export function createHudTracking(): HudTracking {
  return { parts: [], generation: 0 }
}
