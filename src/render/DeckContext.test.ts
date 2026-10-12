import { describe, expect, it } from 'vitest'
import { createSnapshotDeckRuntime } from './DeckContext'
import { createScene } from '../scenes/defaults'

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
