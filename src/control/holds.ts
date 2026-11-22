// Manual holds: when a performer grabs a control (UI/MIDI/keyboard), that
// param leaves the automated stream until released — the auto modulation can
// no longer fight the hand (plan 6.4). Two modes:
// - latch (live default): holds until Release or the next scene load
// - timed: expires 2s after the last grab, then re-enters the automated
//   value over 250ms (no snap).
import { create } from 'zustand'
import { findParam, getParam } from './params'

export type HoldMode = 'latch' | 'timed'

export const HOLD_TIMEOUT = 2
export const REENTRY_MS = 250

interface ManualHold {
  value: number
  /** performance.now() of the last grab (timed mode). */
  at: number
  /** Reentry interpolation source when the hold just expired. */
  releasedAt: number | null
}

interface HoldsState {
  mode: HoldMode
  holds: Map<string, ManualHold>
  setMode: (mode: HoldMode) => void
  grab: (id: string, value: number) => void
  release: (id?: string) => void
  clear: () => void
}

export const useHoldStore = create<HoldsState>((set, get) => ({
  mode: 'latch',
  holds: new Map(),
  setMode: (mode) => {
    // Switching modes re-times active holds; latch→timed lets them expire.
    const now = performance.now()
    const holds = new Map(get().holds)
    for (const hold of holds.values()) hold.at = now
    set({ mode, holds })
  },
  grab: (id, value) => {
    getParam(id) // throws for unknown ids
    const holds = new Map(get().holds)
    holds.set(id, { value, at: performance.now(), releasedAt: null })
    set({ holds })
  },
  release: (id) => {
    const holds = new Map(get().holds)
    if (id) holds.delete(id)
    else holds.clear()
    set({ holds })
  },
  clear: () => set({ holds: new Map() }),
}))

/** Resolve a param through the hold system. Returns null when automated.
 *  Called from effectiveValue every frame — must stay cheap. */
export function holdValue(id: string, now: number, mode: HoldMode): number | null {
  const state = useHoldStore.getState()
  const hold = state.holds.get(id)
  if (!hold) return null
  if (mode === 'latch') return hold.value
  const age = (now - hold.at) / 1000
  if (age < HOLD_TIMEOUT) return hold.value
  // Timed expiry: keep the slot briefly for the reentry interpolation.
  const sinceRelease = now - (hold.releasedAt ?? (hold.releasedAt = now))
  if (sinceRelease >= REENTRY_MS) {
    state.holds.delete(id)
    return null
  }
  return hold.value // caller blends via holdReentry
}

/** 0..1 reentry progress after a timed hold expired (1 = fully automated). */
export function holdReentry(id: string, now: number): number {
  const hold = useHoldStore.getState().holds.get(id)
  if (!hold || hold.releasedAt === null) return 0
  return Math.min(1, (now - hold.releasedAt) / REENTRY_MS)
}

/** Active hold ids (UI: the Release-all button state). */
export function heldParams(): string[] {
  return [...useHoldStore.getState().holds.keys()]
}

/** Params that define WHAT a scene is: its structure and background kind.
 *  A scene switch re-anchors these — everything else (FX, camera, motion,
 *  reactivity…) is the performer's shaping and SURVIVES the switch. */
export function isSceneIdentityParam(id: string): boolean {
  const def = findParam(id)
  // Camera framing is scene identity too: the Wide/Detail preset roles are
  // BUILT on distance/fov — a surviving framing hold would render Detail as
  // wide (or jam the camera inside the object when held at min distance).
  return id === 'background.kind' || def?.structural === true || def?.group === 'camera'
}

/** Release only the scene-identity holds (called on scene load). */
export function releaseSceneIdentityHolds(): void {
  const state = useHoldStore.getState()
  for (const id of [...state.holds.keys()]) {
    if (isSceneIdentityParam(id)) state.holds.delete(id)
  }
}
