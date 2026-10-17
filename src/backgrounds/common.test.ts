import { describe, it, expect } from 'vitest'
import { audioFrame } from '../audio/frame'
import { audioBoost, resolveKindProps } from './common'

describe('resolveKindProps', () => {
  it('fills every registry default when params is empty', () => {
    const p = resolveKindProps({ kind: 'grid', params: {}, colors: ['#111111', '#222222'], assetId: null })
    expect(p.density).toBe(0.5)
    expect(p.speed).toBe(0.4)
    expect(p.depth).toBe(0.5)
    expect(p.scale).toBe(1)
    expect(p.colors).toEqual(['#111111', '#222222'])
  })

  it('keeps provided params as-is (registry normalizes upstream)', () => {
    const p = resolveKindProps({
      kind: 'tunnel',
      params: { density: 1, speed: 2, depth: 0, scale: 4 },
      colors: ['#000000', '#ffffff'], assetId: null,
    })
    expect(p.density).toBe(1)
    expect(p.speed).toBe(2)
    expect(p.depth).toBe(0)
    expect(p.scale).toBe(4)
  })

  it('falls back per-param, not per-object', () => {
    const p = resolveKindProps({
      kind: 'starfield',
      params: { speed: 1.5 },
      colors: ['#0a0a0a', '#f0f0f0'], assetId: null,
    })
    expect(p.speed).toBe(1.5)
    expect(p.density).toBe(0.5)
    expect(p.depth).toBe(0.5)
    expect(p.scale).toBe(1)
  })
})

describe('audioBoost', () => {
  it('stays neutral for frozen backgrounds (speed 0)', () => {
    audioFrame.onsetEnv = 1
    expect(audioBoost(0)).toBe(1)
    audioFrame.onsetEnv = 0
  })

  it('surges gently on onsets for moving backgrounds, capped at 1.18', () => {
    audioFrame.onsetEnv = 1
    expect(audioBoost(0.4)).toBeCloseTo(1.18)
    audioFrame.onsetEnv = 0.5
    expect(audioBoost(2)).toBeCloseTo(1.09)
    audioFrame.onsetEnv = 0
  })
})
