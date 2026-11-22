import { create } from 'zustand'
import { PARAMS, SCENE_PARAMS, getParam, normalizeParamValue } from './params'
import { macroOffsets } from './macros'
import { holdReentry, holdValue, releaseSceneIdentityHolds, useHoldStore } from './holds'

interface ParamState {
  values: Record<string, number>
  sceneEpoch: number
  setParam: (id: string, value: number) => void
}

function defaults(): Record<string, number> {
  return Object.fromEntries(PARAMS.map((p) => [p.id, p.default]))
}

export const useParamStore = create<ParamState>((set) => ({
  values: defaults(),
  sceneEpoch: 0,
  setParam: (id, value) => {
    const p = getParam(id)
    const v = normalizeParamValue(p, value)
    // Every direct write of a MODULATED param is a performer grab (plan 6.4).
    // Global/momentary params (punch, audio input, automation config) are not
    // in the automated stream — holds there were phantom counter noise.
    if (p.scope !== 'global') useHoldStore.getState().grab(id, v)
    set((s) => s.values[id] === v ? s : ({ values: { ...s.values, [id]: v } }))
  },
}))

/** Per-frame modulation offsets (in param units), written by AUTO modulators. */
export const modulation = new Map<string, number>()

/** Base + modulation, clamped to the param's range. Safe to call in useFrame. */
export function effectiveValue(id: string): number {
  const p = getParam(id)
  const now = performance.now()
  const mode = useHoldStore.getState().mode
  const held = holdValue(id, now, mode)
  if (held !== null && mode === 'latch') return Math.min(p.max, Math.max(p.min, held))
  const base = useParamStore.getState().values[id] ?? p.default
  const macro = macroOffsets.get(id) ?? 0
  const mod = modulation.get(id) ?? 0
  const automated = Math.min(p.max, Math.max(p.min, base + macro + mod))
  if (held === null) return automated
  // Timed hold in reentry: blend from the held value back to automated.
  const t = holdReentry(id, now)
  return held + (automated - held) * t
}

export function captureSceneValues(): Record<string, number> {
  const { values } = useParamStore.getState()
  return Object.fromEntries(SCENE_PARAMS.map((def) => [def.id, values[def.id]]))
}

/** Publish one complete scene without touching audio or momentary performance state. */
export function applySceneValues(values: Record<string, number>): void {
  if (Object.keys(values).length !== SCENE_PARAMS.length) throw new Error('Incomplete scene parameters')
  for (const def of SCENE_PARAMS) {
    if (!Object.hasOwn(values, def.id) || normalizeParamValue(def, values[def.id]) !== values[def.id]) {
      throw new Error(`Invalid scene parameter: ${def.id}`)
    }
  }
  modulation.clear()
  // A new scene re-anchors its IDENTITY (structure, background kind) — those
  // holds go. Performance holds (FX/camera/motion tweaks) survive the switch:
  // the performer's knobs are theirs for the whole set.
  releaseSceneIdentityHolds()
  useParamStore.setState((state) => ({
    values: { ...state.values, ...values },
    sceneEpoch: state.sceneEpoch + 1,
  }))
}

/** Test helper / panic button: restore all defaults. */
export function resetParams(): void {
  modulation.clear()
  useParamStore.setState({ values: defaults(), sceneEpoch: 0 })
}
