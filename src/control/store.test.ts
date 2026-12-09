import { describe, it, expect, beforeEach } from 'vitest'
import { useParamStore, modulation, effectiveValue, resetParams, applySceneValues, captureSceneValues } from './store'
import { useHoldStore } from './holds'

describe('param store', () => {
  beforeEach(() => {
    resetParams()
    modulation.clear()
  })
  it('recalls a complete scene atomically while keeping live input and hold controls', () => {
    const scene = { ...captureSceneValues(), 'machine.seed': 37, 'camera.distance': 17, 'effects.bloom': 2 }
    useParamStore.getState().setParam('audio.gain', 2.5)
    useParamStore.getState().setParam('auto.master', 1)
    useParamStore.getState().setParam('punch.trigger', 1)
    modulation.set('effects.bloom', 0.8)
    const published: Record<string, number>[] = []
    const unsubscribe = useParamStore.subscribe((state) => published.push(state.values))
    applySceneValues(scene)
    unsubscribe()
    expect(published).toHaveLength(1)
    expect(published[0]).toMatchObject({ ...scene, 'audio.gain': 2.5, 'auto.master': 1, 'punch.trigger': 1 })
    expect(effectiveValue('effects.bloom')).toBe(2)
  })
  it('rejects incomplete or non-finite recalls before changing output', () => {
    const before = captureSceneValues()
    expect(() => applySceneValues({ 'machine.seed': 7 })).toThrow()
    expect(() => applySceneValues({ ...before, 'effects.bloom': Number.NaN })).toThrow()
    expect(captureSceneValues()).toEqual(before)
  })
  it('setParam clamps to range', () => {
    useParamStore.getState().setParam('effects.glitch', 99)
    expect(useParamStore.getState().values['effects.glitch']).toBe(1)
  })
  it('effectiveValue = base + modulation, clamped to range', () => {
    useParamStore.getState().setParam('effects.glitch', 0.5)
    // setParam grabs a manual hold — release it so the modulation applies.
    useHoldStore.getState().release()
    modulation.set('effects.glitch', 0.3)
    expect(effectiveValue('effects.glitch')).toBeCloseTo(0.8)
    modulation.set('effects.glitch', 5)
    expect(effectiveValue('effects.glitch')).toBe(1) // clamped to max
  })
})
