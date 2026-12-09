// Performance state machine: deck A (live) / deck B (snapshot) with a
// crossfade/dip/cut transition and a manual A/B fader. Invariants (plan 5.4):
// - Exactly one pending request — the latest wins; mashing cannot queue.
// - A not-ready pending keeps the current output; quantized takes that miss
//   their boundary defer to the NEXT boundary (re-reserved when ready).
// - A completed transition COMMITS deck B's scene onto the live stores and
//   silently resets the mix, so the on-air image is always the live deck
//   (sliders/MIDI/keys keep reaching the program mid-set).
// - The manual fader takes over an auto transition at the current mix
//   (pickup semantics); reaching 1 commits + resets, dragging back to 0
//   cancels the pending take (deck B stays loaded, hidden).
import { create } from 'zustand'
import { transport, type Quantize } from '../control/transport'
import { currentProject, useSceneStore } from '../scenes/store'
import type { SceneDocument } from '../scenes/types'

export type TransitionKind = 'cut' | 'crossfade' | 'dip'
export type DeckId = 'A' | 'B'

export interface PendingTake {
  /** Monotonic token; stale completions are ignored. */
  token: number
  /** Snapshot resolved at take time — later library edits never leak in.
   *  A take parked behind a transition or the fader is resolved again when
   *  it loads onto deck B: the commit ahead of it can change (or a Reset
   *  clear) the memory it should play. */
  scene: SceneDocument
  kind: TransitionKind
  quantize: Quantize
  /** Beats for crossfade/dip (cut ignores); resolved to seconds at start. */
  durationBeats: number
}

interface ActiveTransition {
  kind: TransitionKind
  start: number
  /** Seconds, resolved once at start (BPM changes never reverse progress). */
  duration: number
  token: number
}

interface PerformanceState {
  /** Physical A/B crossfader position (0 = A, 1 = B). */
  mix: number
  manual: boolean
  blackout: boolean
  transition: ActiveTransition | null
  pending: PendingTake | null
  /** Deck B's loaded scene snapshot (deck A is always live). */
  loadedScene: SceneDocument | null
  /** The last scene a take committed to the program. loadedScene is not
   *  that: a cancelled or faded-back cue stays loaded on the hidden deck B. */
  programSceneId: string | null
  /** Bumped when a scene is loaded onto deck B (DeckSceneB subscribes). */
  loadVersion: number
  ready: boolean
  loading: boolean
  lastError: string | null
  /** Transition kind/quantize armed for the next pad/Cut launch. */
  armedKind: TransitionKind
  armedQuantize: Quantize
  /** Current bank for pad/keyboard slot launching (0..15). */
  currentBank: number
  /** Frame-mutable output descriptor read by the compositor. */
  output: { mix: number; dip: number; blackout: boolean }
  take: (scene: SceneDocument, kind?: TransitionKind, quantize?: Quantize, durationBeats?: number) => void
  cancelPending: () => void
  setFader: (value: number) => void
  setBlackout: (on: boolean) => void
  setArmed: (kind: TransitionKind, quantize: Quantize) => void
  setBank: (bank: number) => void
  clearError: () => void
  /** Called by the renderer each frame: advances the active transition. */
  pump: (now: number) => void
  /** Called by the renderer when deck B finished its warm-up frame. */
  markReady: () => void
}

const DEFAULT_DURATION_BEATS = 4 // one bar at 4/4

export const usePerformanceStore = create<PerformanceState>((set, get) => {
  let tokenSeq = 0

  const commitLoaded = (token: number): void => {
    const state = get()
    const pending = state.pending
    const scene = pending && pending.token === token ? pending.scene
      : state.loadedScene ?? null
    if (!scene) {
      set({ lastError: 'Take target vanished', pending: null, transition: null, loading: false })
      return
    }
    // Mark the library's playing scene (Cut semantics: activeSceneId follows).
    // Only when the committed scene actually lives in the library — synthetic
    // takes (tests, transient targets) must not break the commit.
    const sceneState = useSceneStore.getState()
    const ws = sceneState.workspace
    if (sceneState.status === 'ready' && ws) {
      const project = currentProject(ws)
      if (project.activeSceneId !== scene.id && project.scenes.some((s) => s.id === scene.id)) {
        sceneState.cutScene(scene.id)
      }
    }
    // Through the scene store, so the outgoing scene is remembered first.
    sceneState.commitProgram(scene)
    // A NEWER pending that arrived mid-transition starts loading now.
    const parked = pending && pending.token !== token ? pending : state.pending && state.pending.token !== token ? state.pending : null
    const newer = parked ? { ...parked, scene: sceneState.resolveTake(parked.scene) } : null
    set({
      mix: 0, manual: false, transition: null,
      pending: newer,
      loading: !!newer,
      ready: false,
      loadedScene: newer ? newer.scene : scene,
      programSceneId: scene.id,
      loadVersion: newer ? get().loadVersion + 1 : get().loadVersion,
      output: { mix: 0, dip: 0, blackout: state.blackout },
    })
  }

  const startTransition = (now: number): void => {
    const pending = get().pending
    if (!pending) return
    if (pending.kind === 'cut') {
      commitLoaded(pending.token)
      return
    }
    const duration = Math.max(0.05, (pending.durationBeats * 60) / Math.max(1, transport.status().bpm))
    set({
      transition: { kind: pending.kind, start: now, duration, token: pending.token },
      loading: false,
      output: { ...get().output, mix: 0, dip: 0 },
    })
  }

  return {
    mix: 0,
    manual: false,
    blackout: false,
    transition: null,
    pending: null,
    loadedScene: null,
    programSceneId: null,
    loadVersion: 0,
    ready: false,
    loading: false,
    lastError: null,
    armedKind: 'crossfade',
    armedQuantize: 'off',
    currentBank: 0,
    output: { mix: 0, dip: 0, blackout: false },

    take(scene, kind = 'cut', quantize = 'off', durationBeats = DEFAULT_DURATION_BEATS) {
      const state = get()
      const token = ++tokenSeq
      const pending: PendingTake = { token, scene, kind, quantize, durationBeats }
      if (state.transition) {
        // A transition is firing: the newest request parks as THE pending;
        // it loads onto deck B right after the commit (commitLoaded chains it).
        set({ pending, lastError: null, manual: false })
        return
      }
      if (state.mix > 0.001 && state.mix < 0.999) {
        // Mid-fader: both decks are hot — park the request (latest wins);
        // the fader resolves (1 commits, 0 cancels).
        set({ pending, lastError: null, manual: false })
        return
      }
      set({
        pending,
        loading: true,
        ready: false,
        lastError: null,
        manual: false, // a fresh take re-engages the auto-run
        loadedScene: scene,
        loadVersion: state.loadVersion + 1,
      })
    },

    cancelPending() {
      const state = get()
      if (state.transition) return // already firing — completes or is taken over
      set({ pending: null, loading: false, ready: false, lastError: null })
    },

    setFader(value) {
      const v = Math.min(1, Math.max(0, value))
      const state = get()
      if (state.transition) {
        // Manual takeover at the current position; the auto-run stops here.
        set({ manual: true, transition: null, mix: v, output: { ...state.output, mix: v, dip: 0 } })
        return
      }
      set({ mix: v, manual: true, output: { ...state.output, mix: v } })
      if (v >= 0.999 && state.pending) {
        if (state.ready && state.loadedScene?.id === state.pending.scene.id) {
          commitLoaded(state.pending.token)
        } else {
          // Parked take reaching the B end by hand: begin loading it now;
          // pump commits it as a hard cut once the deck is warm.
          const scene = useSceneStore.getState().resolveTake(state.pending.scene)
          set({ pending: { ...state.pending, scene }, loading: true, ready: false, loadedScene: scene, loadVersion: get().loadVersion + 1 })
        }
      } else if (v <= 0.001) {
        // Dragged back: cancel the pending take; deck B stays loaded, hidden.
        set({ pending: null, loading: false })
      }
    },

    setBlackout(on) {
      set({ blackout: on, output: { ...get().output, blackout: on } })
    },

    setArmed(kind, quantize) {
      set({ armedKind: kind, armedQuantize: quantize })
    },

    setBank(bank) {
      set({ currentBank: Math.min(15, Math.max(0, bank)) })
    },

    clearError: () => set({ lastError: null }),

    pump(now) {
      const state = get()
      if (state.transition) {
        const { kind, start, duration, token } = state.transition
        const p = Math.min(1, Math.max(0, (now - start) / duration))
        let mix = 0
        let dip = 0
        if (kind === 'crossfade') {
          mix = p
        } else if (kind === 'dip') {
          dip = p < 0.5 ? p * 2 : (1 - p) * 2
          mix = p < 0.5 ? 0 : (p - 0.5) * 2
        }
        set({ mix, output: { ...state.output, mix, dip } })
        if (p >= 1) commitLoaded(token)
        return
      }
      // No active transition: an unquantized ready take starts immediately.
      const pending = state.pending
      if (!pending || !state.ready) return
      if (state.manual && state.mix >= 0.999) {
        // Parked-then-dragged-to-B take: hard cut onto the live surface.
        commitLoaded(pending.token)
      } else if (!state.manual && (pending.quantize === 'off' || pending.kind === 'cut')) {
        startTransition(now)
      }
    },

    markReady() {
      const state = get()
      if (!state.pending) return
      if (state.ready) return
      set({ ready: true, loading: false })
      const pending = state.pending
      if (pending.quantize !== 'off' && pending.kind !== 'cut') {
        // Fire at the next boundary; a missed one re-reserves on the next
        // markReady — reservations are one-shot by design.
        transport.reserve(pending.quantize, () => {
          const current = get()
          if (current.pending?.token !== pending.token || current.transition) return
          startTransition(performance.now() / 1000)
        })
      }
    },
  }
})
