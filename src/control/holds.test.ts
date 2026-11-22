import { describe, expect, it, beforeEach } from 'vitest'
import { heldParams, useHoldStore } from './holds'
import { applySceneValues, effectiveValue, resetParams, useParamStore, modulation } from './store'
import { getParam } from './params'
import { createScene } from '../scenes/defaults'

beforeEach(() => {
  resetParams()
  modulation.clear()
  useHoldStore.getState().clear()
  useHoldStore.setState({ mode: 'latch' })
})

describe('manual holds', () => {
  it('a grabbed param ignores modulation entirely while latched', () => {
    useParamStore.getState().setParam('effects.bloom', 1.2) // grab
    modulation.set('effects.bloom', 2) // auto pushes beyond max
    expect(effectiveValue('effects.bloom')).toBe(1.2)
    expect(heldParams()).toContain('effects.bloom')
  })

  it('release restores the automated stream', () => {
    useParamStore.getState().setParam('effects.bloom', 1.2)
    useHoldStore.getState().release('effects.bloom')
    modulation.set('effects.bloom', 0.5)
    expect(effectiveValue('effects.bloom')).toBeCloseTo(useParamStore.getState().values['effects.bloom'] + 0.5, 5)
  })

  it('timed holds expire and blend back toward the automated value', async () => {
    useHoldStore.setState({ mode: 'timed' })
    useParamStore.getState().setParam('camera.distance', 4)
    modulation.set('camera.distance', 3)
    // Still held right after the grab.
    expect(effectiveValue('camera.distance')).toBe(4)
    // Force expiry by backdating the grab and priming the reentry window.
    const holds = useHoldStore.getState().holds
    const hold = holds.get('camera.distance')!
    // Expired 1.5s ago, reentry primed halfway (125ms of 250ms).
    hold.at = performance.now() - 3500
    hold.releasedAt = performance.now() - 125
    const automated = Math.min(30, Math.max(2, getParam('camera.distance').default + 3))
    const value = effectiveValue('camera.distance')
    expect(value).toBeGreaterThan(Math.min(4, automated) + 0.01)
    expect(value).toBeLessThan(Math.max(4, automated) - 0.01)
  })

  it('a new scene load re-anchors identity holds but keeps performance holds', () => {
    useParamStore.getState().setParam('effects.bloom', 2) // performance
    useParamStore.getState().setParam('machine.seed', 555) // scene identity
    useParamStore.getState().setParam('background.kind', 5) // scene identity
    useParamStore.getState().setParam('camera.distance', 2) // framing identity
    expect(heldParams().length).toBe(4)
    const scene = createScene('Fresh')
    scene.values['effects.bloom'] = 0.4
    scene.values['machine.seed'] = 999
    applySceneValues(scene.values)
    // Identity holds released — the scene's own structure and framing apply.
    expect(heldParams()).toEqual(['effects.bloom'])
    expect(effectiveValue('machine.seed')).toBe(999)
    expect(effectiveValue('camera.distance')).toBe(scene.values['camera.distance'])
    // The performer's FX tweak survives the switch.
    expect(effectiveValue('effects.bloom')).toBe(2)
  })

  it('global and momentary params never create holds', () => {
    useParamStore.getState().setParam('punch.trigger', 1)
    useParamStore.getState().setParam('audio.gain', 2)
    expect(heldParams()).toHaveLength(0)
  })
})
