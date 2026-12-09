// Auto Director runtime state: the pause latch that manual launches set and
// only an explicit Resume clears (plan 9.3 — automation never overrides the
// performer's intent silently). Zustand so the UI reacts to the latch.
import { create } from 'zustand'

interface DirectorState {
  paused: boolean
  /** Scene id the Director itself launched last (excluded from pause logic). */
  lastLaunched: string | null
  pause: () => void
  resume: () => void
}

export const useDirectorStore = create<DirectorState>((set) => ({
  paused: false,
  lastLaunched: null,
  pause: () => set({ paused: true }),
  resume: () => set({ paused: false }),
}))

/** Any manual (non-auto) scene-family launch pauses the Director. */
export function noteManualLaunch(): void {
  useDirectorStore.getState().pause()
}

export function resumeDirector(): void {
  useDirectorStore.getState().resume()
}
