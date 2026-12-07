import { describe, expect, it, beforeEach } from 'vitest'
import { getParam, PARAMS } from './params'
import { activateMacros, macroOffsets, recomputeMacroOffsets, useMacroStore } from './macros'
import { applySceneValues, captureSceneValues, effectiveValue, resetParams, useParamStore } from './store'
import { createScene } from '../scenes/defaults'
import { parseScene } from '../scenes/schema'
import type { MacroDefinition } from '../scenes/types'

type MacroBindings = { paramId: string; min: number; max: number; invert: boolean }[]

function macrosWith(bindings: MacroBindings, index = 0): MacroDefinition[] {
  return Array.from({ length: 8 }, (_, i) => (i === index ? { name: `M${i}`, bindings } : { name: `M${i}`, bindings: [] }))
}

beforeEach(() => {
  resetParams()
  useMacroStore.setState({ values: new Array(8).fill(0.5) })
  macroOffsets.clear()
})

describe('performance macros', () => {
  it('center position is neutral: no offsets at 0.5', () => {
    const macros = macrosWith([{ paramId: 'effects.bloom', min: 0, max: 3, invert: false }])
    recomputeMacroOffsets(macros, [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5])
    expect(macroOffsets.get('effects.bloom')).toBeUndefined()
    expect(effectiveValue('effects.bloom')).toBe(getParam('effects.bloom').default)
  })

  it('macro offsets add onto the scene base and clamp to range', () => {
    const macros = macrosWith([{ paramId: 'effects.bloom', min: 0, max: 3, invert: false }])
    useMacroStore.getState().setMacro(0, 1)
    recomputeMacroOffsets(macros, useMacroStore.getState().values)
    // value 1 → map=3, neutral map(0.5)=1.5 → offset +1.5 on default 0.7
    expect(effectiveValue('effects.bloom')).toBeCloseTo(0.7 + 1.5, 5)
    useMacroStore.getState().setMacro(0, 0)
    recomputeMacroOffsets(macros, useMacroStore.getState().values)
    // value 0 → map=0 → offset -1.5 → clamped at min 0
    expect(effectiveValue('effects.bloom')).toBe(0)
  })

  it('invert mirrors the knob; multiple bindings on one param sum', () => {
    const macros: MacroDefinition[] = Array.from({ length: 8 }, () => ({ name: 'M', bindings: [] as MacroBindings }))
    macros[0] = { name: 'M0', bindings: [{ paramId: 'camera.distance', min: 2, max: 30, invert: false }] }
    macros[1] = { name: 'M1', bindings: [{ paramId: 'camera.distance', min: 2, max: 30, invert: false }] }
    const values = [1, 1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]
    recomputeMacroOffsets(macros, values)
    const base = getParam('camera.distance').default
    // each macro: map(1)=30, map(0.5)=16 → offset +14; two macros → +28 → clamp 30
    expect(effectiveValue('camera.distance')).toBe(30)
    const inverted: MacroDefinition[] = Array.from({ length: 8 }, () => ({ name: 'M', bindings: [] as MacroBindings }))
    inverted[0] = { name: 'M0', bindings: [{ paramId: 'camera.distance', min: 2, max: 30, invert: true }] }
    recomputeMacroOffsets(inverted, [0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5])
    // inverted: value 0 → 1 → map 30 → offset +14 → clamp 30
    expect(effectiveValue('camera.distance')).toBe(Math.min(30, base + 14))
  })

  it('live setMacro path recomputes offsets end-to-end', () => {
    const scene = createScene('MacroScene')
    scene.macros[0].bindings = [{ paramId: 'machine.reactivity', min: 0, max: 2, invert: false }]
    applySceneValues(scene.values)
    activateMacros(scene.macros)
    useMacroStore.getState().setMacro(0, 1)
    expect(effectiveValue('machine.reactivity')).toBeCloseTo(2, 5)
    useMacroStore.getState().setMacro(0, 0.5)
    expect(effectiveValue('machine.reactivity')).toBeCloseTo(scene.values['machine.reactivity'], 5)
  })

  it('scene values capture the base, not macro offsets', () => {
    const scene = createScene('Base')
    applySceneValues(scene.values)
    recomputeMacroOffsets(macrosWith([{ paramId: 'effects.bloom', min: 0, max: 3, invert: false }]), [1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5])
    useMacroStore.setState({ values: [1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5] })
    const captured = captureSceneValues()
    expect(captured['effects.bloom']).toBe(useParamStore.getState().values['effects.bloom'])
  })

  it('bindings only accept continuous non-global params (schema guard)', () => {
    const scene = createScene('Guard')
    scene.macros[0].bindings = [{ paramId: 'audio.gain', min: 0, max: 2, invert: false }]
    expect(() => parseScene(scene)).toThrow(/continuous, non-global/)
  })

  it('drops bindings to structural selectors so older projects still load', () => {
    const scene = createScene('Legacy')
    scene.macros[0].bindings = [
      { paramId: 'machine.seed', min: 0, max: 1, invert: false },
      { paramId: 'effects.bloom', min: 0, max: 2, invert: false },
      { paramId: 'machine.pattern', min: 0, max: 1, invert: false },
    ]
    expect(parseScene(scene).macros[0].bindings.map((b) => b.paramId)).toEqual(['effects.bloom'])
  })
})

void PARAMS
