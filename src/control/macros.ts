// Performance macros: eight live knobs whose meaning is stored per scene
// (MacroDefinition.bindings). A macro writes an OFFSET onto its bound params:
//   offset = map(value) - map(0.5)
// so the center position is always neutral and multiple macros add up
// regardless of order. Offsets ride between the scene base and AUTO
// modulation inside effectiveValue (plan 6.4).
import { create } from 'zustand'
import { getParam } from './params'
import type { MacroDefinition } from '../scenes/types'

/** Live macro offsets in param units, keyed by param id. */
export const macroOffsets = new Map<string, number>()

export const useMacroStore = create<{
  values: number[]
  setMacro: (index: number, value01: number) => void
}>((set, get) => ({
  values: new Array<number>(8).fill(0.5),
  setMacro: (index, value01) => {
    if (index < 0 || index > 7) return
    const v = Math.min(1, Math.max(0, value01))
    const values = [...get().values]
    values[index] = v
    set({ values })
    recomputeMacroOffsets(activeMacros, values)
  },
}))

/** The active scene's macro definitions; set on every scene commit. */
let activeMacros: MacroDefinition[] | null = null

function mapValue(v01: number, min: number, max: number, invert: boolean): number {
  const v = invert ? 1 - v01 : v01
  return min + v * (max - min)
}

/** Recompute every bound param's offset. Cheap: at most 8*16 entries. */
export function recomputeMacroOffsets(macros: MacroDefinition[] | null, values: number[]): void {
  macroOffsets.clear()
  if (!macros) return
  for (let i = 0; i < Math.min(8, macros.length); i++) {
    const macro = macros[i]
    const value = values[i] ?? 0.5
    for (const binding of macro.bindings) {
      const def = getParam(binding.paramId)
      const mapped = mapValue(value, binding.min, binding.max, binding.invert)
      const neutral = mapValue(0.5, binding.min, binding.max, binding.invert)
      const offset = Math.min(def.max, Math.max(def.min, mapped)) - Math.min(def.max, Math.max(def.min, neutral))
      if (offset !== 0) {
        macroOffsets.set(binding.paramId, (macroOffsets.get(binding.paramId) ?? 0) + offset)
      }
    }
  }
}

/** Called when a scene becomes the program (cut/commit/boot). */
export function activateMacros(macros: MacroDefinition[]): void {
  activeMacros = macros
  recomputeMacroOffsets(activeMacros, useMacroStore.getState().values)
}

export function getActiveMacros(): MacroDefinition[] | null {
  return activeMacros
}
