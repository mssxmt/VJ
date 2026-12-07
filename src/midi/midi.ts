// MIDI v2 runtime: connection lifecycle, learn, and binding execution with
// press/release edges, CC threshold-crossing toggles, note double-fire
// guards, and pickup takeover. All target mutations go through dispatch()
// (commands) so MIDI, keyboard and UI behave identically.
import { create } from 'zustand'
import {
  parseBindings, parseMidiMessage, parseRealtime, mappingKey, migrateLegacyMappings,
  serializeBindings, describeTarget,
  type BindingTarget, type MidiBinding, type MidiMsg,
} from './mapping'
import { dispatch } from '../control/commands'
import { findParam, clamp01ToRange, nextPressValue, rangeTo01, type ParamDef } from '../control/params'
import { useParamStore } from '../control/store'
import { useMacroStore } from '../control/macros'
import { usePerformanceStore } from '../performance/store'
import { transport } from '../control/transport'

const STORAGE_KEY_V2 = 'vj.midi.bindings'
const STORAGE_KEY_V1 = 'vj.midi.mappings'
/** Pickup captures when the incoming value is within this of the current. */
const PICKUP_EPSILON = 2 / 127

export interface LearnRequest {
  target: BindingTarget
  label: string
}

interface MidiState {
  supported: boolean
  connected: { id: string; name: string }[]
  bindings: MidiBinding[]
  learning: LearnRequest | null
  error: string | null
  init: () => Promise<void>
  startLearn: (target: BindingTarget, label: string) => void
  cancelLearn: () => void
  removeBinding: (id: string) => void
  setBindingTakeover: (id: string, takeover: MidiBinding['takeover']) => void
  exportJson: () => string
  importJson: (json: string) => void
  clearError: () => void
}

function loadBindings(): MidiBinding[] {
  if (typeof localStorage === 'undefined') return []
  const v2 = localStorage.getItem(STORAGE_KEY_V2)
  if (v2 !== null) {
    try {
      return parseBindings(v2)
    } catch {
      // Corrupt v2 data must not brick the app; fall back to migration.
    }
  }
  const v1 = localStorage.getItem(STORAGE_KEY_V1)
  const migrated = v1 ? migrateLegacyMappings(v1) : []
  if (migrated.length > 0) {
    localStorage.setItem(STORAGE_KEY_V2, serializeBindings(migrated))
  }
  return migrated
}

function persist(bindings: MidiBinding[]): void {
  localStorage.setItem(STORAGE_KEY_V2, serializeBindings(bindings))
}

/** Per-binding runtime edge state (press latch, last CC value, pickup). */
interface EdgeState {
  pressed: boolean
  lastValue01: number | null
  captured: boolean
}
const edgeStates = new Map<string, EdgeState>()

function edgeOf(bindingId: string): EdgeState {
  let state = edgeStates.get(bindingId)
  if (!state) {
    state = { pressed: false, lastValue01: null, captured: false }
    edgeStates.set(bindingId, state)
  }
  return state
}

/** Current 0..1 position of a binding's target (for pickup). */
function targetPosition01(target: BindingTarget): number {
  switch (target.kind) {
    case 'param': {
      const def = findParam(target.id)
      if (!def) return 0
      return rangeTo01(def, useParamStore.getState().values[target.id] ?? def.default)
    }
    case 'macro':
      return useMacroStore.getState().values[target.index] ?? 0.5
    case 'crossfade':
      return usePerformanceStore.getState().mix
    default:
      return 0
  }
}

function applyTarget(target: BindingTarget, value01: number): void {
  switch (target.kind) {
    case 'param': {
      const def = findParam(target.id)
      if (!def) return
      dispatch({ type: 'parameter.set', id: target.id, value: clamp01ToRange(def, value01) }, 'midi')
      return
    }
    case 'macro':
      dispatch({ type: 'macro.set', index: target.index, value01 }, 'midi')
      return
    case 'crossfade':
      dispatch({ type: 'crossfade.set', value01 }, 'midi')
      return
    case 'blackout':
      dispatch({ type: 'blackout.set', on: value01 > 0.5 }, 'midi')
      return
    case 'slotLaunch':
      if (value01 > 0) dispatch({ type: 'slot.launch', bank: target.bank, slot: target.slot }, 'midi')
      return
    case 'sceneNext':
      if (value01 > 0) dispatch({ type: 'scene.next' }, 'midi')
      return
    case 'scenePrevious':
      if (value01 > 0) dispatch({ type: 'scene.previous' }, 'midi')
      return
    case 'bankNext':
      if (value01 > 0) dispatch({ type: 'bank.next' }, 'midi')
      return
    case 'bankPrevious':
      if (value01 > 0) dispatch({ type: 'bank.previous' }, 'midi')
      return
    case 'transportTap':
      if (value01 > 0) dispatch({ type: 'transport.tap' }, 'midi')
      return
    case 'transportStart':
      if (value01 > 0) dispatch({ type: 'transport.start' }, 'midi')
      return
    case 'transportStop':
      if (value01 > 0) dispatch({ type: 'transport.stop' }, 'midi')
      return
    case 'punchHold':
      dispatch({ type: 'punch.hold', pressed: value01 > 0.5 }, 'midi')
      return
  }
}

/** Execute one message against the active bindings. */
function handleMessage(
  msg: MidiMsg,
  input: { id: string; name: string },
  state: { get: () => MidiState; set: (partial: Partial<MidiState>) => void },
): void {
  const key = mappingKey(msg)
  const { learning, bindings } = state.get()

  if (learning) {
    // Learn only press-like messages: note-off and zero-velocity are releases,
    // realtime never reaches here. CC learns on any value.
    if (msg.type === 'note' && msg.value01 <= 0) return
    const existing = bindings.filter((b) => b.deviceId === input.id && mappingKey(b.message) === key)
    const binding: MidiBinding = {
      id: crypto.randomUUID(),
      deviceId: input.id,
      deviceName: input.name,
      message: { type: msg.type, channel: msg.channel, number: msg.type === 'cc' ? msg.controller! : msg.note! },
      target: learning.target,
      mode: defaultModeFor(learning.target, msg.type),
      takeover: 'pickup',
    }
    // One physical control drives one target: replace prior bindings on it.
    const next = [...bindings.filter((b) => !existing.includes(b)), binding]
    persist(next)
    edgeStates.delete(binding.id)
    state.set({ bindings: next, learning: null })
    return
  }

  for (const binding of bindings) {
    if (mappingKey(binding.message) !== key) continue
    if (binding.deviceId !== null && binding.deviceId !== input.id) continue
    const edge = edgeOf(binding.id)

    if (msg.type === 'note') {
      const press = msg.value01 > 0
      if (press === edge.pressed) continue // no double-fire on repeat frames
      edge.pressed = press
      if (binding.mode === 'momentary') {
        applyTarget(binding.target, press ? 1 : 0)
      } else if (press) {
        // toggle/absolute actions fire once per press
        if (binding.target.kind === 'param') {
          const def = findParam(binding.target.id)
          if (!def) continue
          if (def.toggle || binding.mode === 'toggle') {
            // A toggle-mode pad on a selector (machine.pattern) steps it.
            const value = nextPressValue(def, useParamStore.getState().values[def.id])
            dispatch({ type: 'parameter.set', id: def.id, value }, 'midi')
          } else {
            dispatch({ type: 'parameter.set', id: def.id, value: clamp01ToRange(def, msg.value01) }, 'midi')
          }
        } else {
          applyTarget(binding.target, 1)
        }
      }
      continue
    }

    // CC
    const value01 = msg.value01
    if (binding.mode === 'toggle') {
      // Edge = threshold crossing, not every nonzero value.
      const was = (edge.lastValue01 ?? 0) > 0.5
      const now = value01 > 0.5
      edge.lastValue01 = value01
      if (now !== was) {
        if (binding.target.kind === 'param') {
          const def = findParam(binding.target.id)
          if (def && ccToggleSteps(def, was, now)) {
            const value = nextPressValue(def, useParamStore.getState().values[def.id])
            dispatch({ type: 'parameter.set', id: def.id, value }, 'midi')
          }
        } else {
          applyTarget(binding.target, now ? 1 : 0)
        }
      }
      continue
    }
    // absolute (or momentary CC — rare, treat as absolute)
    edge.lastValue01 = value01
    if (binding.takeover === 'pickup' && !edge.captured) {
      const current = targetPosition01(binding.target)
      if (Math.abs(value01 - current) <= PICKUP_EPSILON || value01 === 0 || value01 === 1) {
        edge.captured = true
      } else {
        continue // wait for the performer to reach the current position
      }
    }
    applyTarget(binding.target, value01)
  }
}

/** Whether a CC toggle-mode threshold crossing steps the param. On/off
 *  params follow every crossing (latching hardware sends 127 then 0); a
 *  selector steps on the press only — stepping on the release too moved a
 *  momentary button two patterns per press and skipped every odd one. */
export function ccToggleSteps(def: ParamDef, was: boolean, now: boolean): boolean {
  if (was === now) return false
  return def.toggle === true || now
}

export function defaultModeFor(target: BindingTarget, messageType: 'cc' | 'note'): MidiBinding['mode'] {
  if (target.kind === 'punchHold' || target.kind === 'blackout') return 'momentary'
  if (target.kind === 'param') {
    const def = findParam(target.id)
    if (def?.toggle) return 'toggle'
    // A pad on a selector (pattern, camera mode...) steps it; absolute would
    // pick the value by velocity (127 always landed on the last pattern).
    if (messageType === 'note' && def?.kind === 'integer') return 'toggle'
  }
  return messageType === 'note' && target.kind !== 'param' && target.kind !== 'macro' && target.kind !== 'crossfade'
    ? 'momentary'
    : 'absolute'
}

export const useMidiStore = create<MidiState>((set, get) => {
  let initPromise: Promise<void> | null = null

  return {
    supported: typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator,
    connected: [],
    bindings: typeof localStorage === 'undefined' ? [] : loadBindings(),
    learning: null,
    error: null,

    init: () => {
      if (initPromise) return initPromise
      if (!get().supported) return Promise.resolve()
      initPromise = (async () => {
        try {
          const access = await navigator.requestMIDIAccess()
          const attach = () => {
            const connected: { id: string; name: string }[] = []
            access.inputs.forEach((input) => {
              connected.push({ id: input.id, name: input.name ?? 'unknown' })
              input.onmidimessage = (e: MIDIMessageEvent) => {
                if (!e.data) return
                const realtime = parseRealtime(e.data)
                if (realtime) {
                  if (realtime === 'clock') transport.midiClock()
                  else if (realtime === 'start') transport.midiStart()
                  else if (realtime === 'continue') transport.midiContinue()
                  else if (realtime === 'stop') transport.midiStop()
                  else transport.midiSongPosition(realtime.spp)
                  return
                }
                const msg = parseMidiMessage(e.data)
                if (!msg) return
                handleMessage(msg, { id: input.id, name: input.name ?? 'unknown' }, { get, set })
              }
            })
            set({ connected })
          }
          access.onstatechange = attach
          attach()
        } catch (error) {
          set({ error: error instanceof Error ? error.message : String(error) })
        }
      })()
      return initPromise
    },

    startLearn: (target, label) => set({ learning: { target, label: label || describeTarget(target) }, error: null }),
    cancelLearn: () => set({ learning: null }),

    removeBinding: (id) => {
      const next = get().bindings.filter((b) => b.id !== id)
      edgeStates.delete(id)
      persist(next)
      set({ bindings: next })
    },

    setBindingTakeover: (id, takeover) => {
      const next = get().bindings.map((b) => (b.id === id ? { ...b, takeover } : b))
      persist(next)
      set({ bindings: next })
    },

    exportJson: () => serializeBindings(get().bindings),

    importJson: (json) => {
      try {
        const parsed = parseBindings(json)
        persist(parsed)
        edgeStates.clear()
        set({ bindings: parsed, error: null })
      } catch (error) {
        set({ error: error instanceof Error ? error.message : String(error) })
      }
    },

    clearError: () => set({ error: null }),
  }
})
