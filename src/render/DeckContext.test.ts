import { describe, expect, it } from 'vitest'
import { createDeckRuntime } from './DeckContext'

describe('deck runtime ownership', () => {
  it('keeps orientation, tracking and punch state independent between decks', () => {
    const a = createDeckRuntime(() => 0)
    const b = createDeckRuntime(() => 0)
    a.punch.value = 0.8
    a.tracking.generation = 3
    a.tracking.parts.push({
      mesh: {} as never,
      partId: 1,
      band: 0,
      flatIndex: 0,
      poseStamp: 0,
    })
    a.orientation.quaternion.set(0, 0, 0, 1)
    expect(b.punch.value).toBe(0)
    expect(b.tracking.generation).toBe(0)
    expect(b.tracking.parts).toHaveLength(0)
    expect(b.orientation.quaternion.w).toBe(1)
  })

  it('resolves parameters through the deck-owned reader', () => {
    const values: Record<string, number> = { 'effects.bloom': 2.5 }
    const deck = createDeckRuntime((id) => values[id] ?? 0)
    expect(deck.read('effects.bloom')).toBe(2.5)
    values['effects.bloom'] = 0.5
    expect(deck.read('effects.bloom')).toBe(0.5)
  })

  it('never touches the DOM at creation or read time', () => {
    expect(() => {
      const deck = createDeckRuntime(() => 1)
      deck.read('machine.seed')
      deck.punch.value = 0.1
    }).not.toThrow()
  })
})
