import { describe, expect, it, beforeEach } from 'vitest'
import { createLiveDeckRuntime, createSnapshotDeckRuntime } from './DeckContext'
import { createScene } from '../scenes/defaults'
import { applySceneValues, resetParams, useParamStore, modulation } from '../control/store'
import { useHoldStore } from '../control/holds'
import { applySceneLook } from '../scenes/look'

describe('live deck evaluation chain', () => {
  beforeEach(() => {
    resetParams()
    modulation.clear()
    useHoldStore.getState().clear()
  })

  it('render reads honor manual holds across scene loads (the render-level fix)', () => {
    const deck = createLiveDeckRuntime()
    useParamStore.getState().setParam('effects.bloom', 2.6) // performer grab
    const scene = createScene('Next')
    scene.values['effects.bloom'] = 0.3
    applySceneValues(scene.values)
    // The base re-anchored, but the render must keep the performer's value.
    expect(deck.read('effects.bloom')).toBe(2.6)
    useHoldStore.getState().release('effects.bloom')
    expect(deck.read('effects.bloom')).toBe(0.3)
  })

  it('render reads include AUTO modulation and clamp to range', () => {
    const deck = createLiveDeckRuntime()
    modulation.set('effects.bloom', 5)
    expect(deck.read('effects.bloom')).toBe(3) // clamped to max
  })
})

describe('deck runtime ownership', () => {
  it('snapshot deck loads scenes and notifies subscribers', () => {
    const deck = createSnapshotDeckRuntime() as ReturnType<typeof createSnapshotDeckRuntime> & { __load: (s: ReturnType<typeof createScene>) => void }
    const loads: number[] = []
    const looks: number[] = []
    deck.onSceneEpoch(() => loads.push(1))
    deck.onLookChange(() => looks.push(1))
    const scene = createScene('Loaded')
    scene.values['machine.seed'] = 555
    scene.palette.main = '#123456'
    deck.__load(scene)
    expect(deck.read('machine.seed')).toBe(555)
    expect(deck.look().palette.main).toBe('#123456')
    expect(loads).toHaveLength(1)
    expect(looks).toHaveLength(1)
    expect(deck.valuesVersion()).toBeGreaterThan(0)
  })

  it('look() keeps its identity until the look changes, so a role switch with the same palette still re-renders layers', () => {
    const live = createLiveDeckRuntime()
    const intro = createScene('Intro')
    intro.layers = [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', enabled: true, kind: 'spectrum', seed: 1, params: { bars: 24 }, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], material: 'emissive' }]
    const drop = { ...intro, layers: [{ ...intro.layers[0]!, params: { bars: 48 } }] }
    applySceneLook(intro)
    const first = live.look()
    expect(live.look()).toBe(first)
    applySceneLook(drop)
    expect(live.look()).not.toBe(first)
    expect(live.look().layers[0]!.params.bars).toBe(48)

    const snapshot = createSnapshotDeckRuntime() as ReturnType<typeof createSnapshotDeckRuntime> & { __load: (s: typeof intro) => void }
    snapshot.__load(intro)
    const loaded = snapshot.look()
    expect(snapshot.look()).toBe(loaded)
    snapshot.__load(drop)
    expect(snapshot.look()).not.toBe(loaded)
  })

  it('keeps punch/tracking state independent between decks', () => {
    const a = createSnapshotDeckRuntime()
    const b = createSnapshotDeckRuntime()
    a.punch.value = 0.8
    a.tracking.generation = 3
    expect(b.punch.value).toBe(0)
    expect(b.tracking.generation).toBe(0)
  })

  it('never touches the DOM at creation or read time', () => {
    expect(() => {
      const deck = createSnapshotDeckRuntime()
      deck.read('machine.seed')
      deck.values()
      deck.look()
    }).not.toThrow()
  })
})
