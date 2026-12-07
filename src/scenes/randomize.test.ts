import { describe, expect, it } from 'vitest'
import { createScene } from './defaults'
import { parseScene } from './schema'
import { AllDomainsLockedError, LOCK_DOMAINS, candidateSummary, generateCandidates, randomizeScene } from './randomize'
import type { LockDomain } from './types'
import { PATTERN_COUNT } from '../machine/patterns'
import { CAMERA_MODES } from '../camera/modes'
import type { SceneDocument } from './types'

function baseScene(overrides: Partial<SceneDocument['randomization']> = {}): SceneDocument {
  const scene = createScene('Base')
  return parseScene({ ...scene, randomization: { lockedDomains: [], intensity: 0.8, ...overrides } })
}

describe('randomizeScene', () => {
  it('is deterministic: same seed and mode produce the same document', () => {
    const scene = baseScene()
    const a = randomizeScene({ scene, mode: 'remix', seed: 12345 })
    const b = randomizeScene({ scene, mode: 'remix', seed: 12345 })
    expect(a).toEqual(b)
    const c = randomizeScene({ scene, mode: 'remix', seed: 999 })
    expect(JSON.stringify(c)).not.toEqual(JSON.stringify(b))
  })

  it('intensity 0 returns the input unchanged', () => {
    const scene = baseScene({ intensity: 0 })
    expect(randomizeScene({ scene, mode: 'newWorld', seed: 7 })).toEqual(scene)
  })

  it('variation preserves the world look: palette, background kind and colors stay', () => {
    const scene = baseScene()
    scene.values['background.kind'] = 3
    const varied = randomizeScene({ scene, mode: 'variation', seed: 42 })
    expect(varied.palette).toEqual(scene.palette)
    expect(varied.background.colors).toEqual(scene.background.colors)
    expect(varied.values['background.kind']).toBe(3)
    expect(varied.lighting).toEqual(scene.lighting)
  })

  it('variation re-rolls the machine seed', () => {
    const scene = baseScene()
    const varied = randomizeScene({ scene, mode: 'variation', seed: 42 })
    expect(varied.values['machine.seed']).not.toBe(scene.values['machine.seed'])
  })

  it('respects domain locks: locked domains are byte-identical after newWorld', () => {
    const locked: LockDomain[] = ['palette', 'background', 'lighting']
    const scene = baseScene({ lockedDomains: locked })
    const rolled = randomizeScene({ scene, mode: 'newWorld', seed: 77 })
    expect(rolled.palette).toEqual(scene.palette)
    expect(rolled.background).toEqual(scene.background)
    expect(rolled.lighting).toEqual(scene.lighting)
    // unlocked object domain did move
    expect(rolled.values['machine.seed']).not.toBe(scene.values['machine.seed'])
  })

  it('never touches global or performance params', () => {
    const scene = baseScene()
    scene.values['punch.trigger'] = 1
    const rolled = randomizeScene({ scene, mode: 'newWorld', seed: 5 })
    expect(rolled.values['punch.trigger']).toBe(1)
    expect(rolled.values['audio.gain']).toBe(scene.values['audio.gain'])
    expect(rolled.values['auto.master']).toBe(scene.values['auto.master'])
    expect(rolled.values['hud.visible']).toBe(scene.values['hud.visible'])
    expect(rolled.values['machine.visible']).toBe(scene.values['machine.visible'])
  })

  it('re-picks the object pattern only for a new world', () => {
    const scene = baseScene()
    scene.values['machine.pattern'] = 3
    expect(randomizeScene({ scene, mode: 'variation', seed: 5 }).values['machine.pattern']).toBe(3)
    expect(randomizeScene({ scene, mode: 'remix', seed: 5 }).values['machine.pattern']).toBe(3)
    const picks = new Set(
      Array.from({ length: 24 }, (_, i) => randomizeScene({ scene, mode: 'newWorld', seed: i }).values['machine.pattern']),
    )
    expect(picks.size).toBeGreaterThan(3)
    for (const p of picks) expect(Number.isInteger(p) && p >= 0 && p < PATTERN_COUNT).toBe(true)
  })

  it('keeps the object pattern when the object domain is locked', () => {
    const scene = baseScene({ lockedDomains: ['object'] })
    scene.values['machine.pattern'] = 2
    expect(randomizeScene({ scene, mode: 'newWorld', seed: 9 }).values['machine.pattern']).toBe(2)
  })

  it('re-frames the camera mode only for a new world, and never under a motion lock', () => {
    const scene = baseScene()
    scene.values['camera.mode'] = 1
    expect(randomizeScene({ scene, mode: 'variation', seed: 5 }).values['camera.mode']).toBe(1)
    expect(randomizeScene({ scene, mode: 'remix', seed: 5 }).values['camera.mode']).toBe(1)
    const picks = new Set(
      Array.from({ length: 24 }, (_, i) => randomizeScene({ scene, mode: 'newWorld', seed: i }).values['camera.mode']),
    )
    expect(picks.size).toBe(CAMERA_MODES.length)
    const locked = baseScene({ lockedDomains: ['motion'] })
    locked.values['camera.mode'] = 3
    for (let i = 0; i < 8; i++) expect(randomizeScene({ scene: locked, mode: 'newWorld', seed: i }).values['camera.mode']).toBe(3)
  })

  it('throws a typed error when every domain is locked', () => {
    const scene = baseScene({ lockedDomains: [...LOCK_DOMAINS] })
    expect(() => randomizeScene({ scene, mode: 'remix', seed: 1 })).toThrow(AllDomainsLockedError)
  })

  it('produces schema-valid documents (roundtrip through parseScene)', () => {
    const scene = baseScene()
    for (const mode of ['variation', 'remix', 'newWorld'] as const) {
      const rolled = randomizeScene({ scene, mode, seed: 31 })
      expect(() => parseScene({ ...rolled, name: rolled.name.trim() || 'x' })).not.toThrow()
    }
  })

  it('layer params stay within the registry after any mode', () => {
    const scene = baseScene()
    const withLayer = parseScene({
      ...scene,
      layers: [{
        id: crypto.randomUUID(), enabled: true, kind: 'primitives', seed: 12,
        params: { count: 40, size: 1.5, spread: 8, arrangement: 1, jitter: 0.4, spin: 0.2, pulse: 0.5 },
        position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], material: 'chrome',
      }],
    })
    for (const mode of ['variation', 'remix', 'newWorld'] as const) {
      const rolled = randomizeScene({ scene: withLayer, mode, seed: 17 })
      expect(rolled.layers).toHaveLength(1)
      expect(() => parseScene(rolled)).not.toThrow()
    }
  })

  it('candidates derive deterministically from the base seed', () => {
    const scene = baseScene()
    const candidates = generateCandidates(scene, 'remix', 1000, 8)
    expect(candidates).toHaveLength(8)
    expect(candidates.map((c) => c.seed)).toEqual([1000, 1001, 1002, 1003, 1004, 1005, 1006, 1007])
    const again = generateCandidates(scene, 'remix', 1000, 8)
    expect(again).toEqual(candidates)
  })

  it('candidateSummary reports the deltas that matter', () => {
    const scene = baseScene()
    const candidate = randomizeScene({ scene, mode: 'newWorld', seed: 3 })
    const summary = candidateSummary(scene, candidate)
    expect(summary).toContain('seed')
  })
})
