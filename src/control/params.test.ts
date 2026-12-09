import { describe, it, expect } from 'vitest'
import { PARAMS, getParam, clamp01ToRange, nextPressValue, rangeTo01 } from './params'
import { PATTERN_COUNT } from '../machine/patterns'

describe('parameter registry', () => {
  it('has unique ids', () => {
    const ids = PARAMS.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('defaults are within range', () => {
    for (const p of PARAMS) {
      expect(p.default).toBeGreaterThanOrEqual(p.min)
      expect(p.default).toBeLessThanOrEqual(p.max)
    }
  })
  it('getParam returns def or throws for unknown id', () => {
    expect(getParam('machine.seed').id).toBe('machine.seed')
    expect(() => getParam('nope')).toThrow()
  })
  it('maps normalized 0-1 values to param range and back', () => {
    const p = getParam('effects.glitch')
    expect(clamp01ToRange(p, 0)).toBe(p.min)
    expect(clamp01ToRange(p, 1)).toBe(p.max)
    expect(rangeTo01(p, p.min)).toBe(0)
    expect(rangeTo01(p, p.max)).toBe(1)
  })
})

describe('nextPressValue', () => {
  it('flips toggles', () => {
    const p = getParam('hud.visible')
    expect(nextPressValue(p, 1)).toBe(0)
    expect(nextPressValue(p, 0)).toBe(1)
  })
  it('steps the pattern selector through every pattern and wraps', () => {
    const p = getParam('machine.pattern')
    expect(p.max).toBe(PATTERN_COUNT - 1)
    expect(nextPressValue(p, 0)).toBe(1)
    expect(nextPressValue(p, PATTERN_COUNT - 1)).toBe(0)
  })
  it('jumps continuous params between their ends', () => {
    const p = getParam('effects.glitch')
    expect(nextPressValue(p, 0.1)).toBe(p.max)
    expect(nextPressValue(p, 0.9)).toBe(p.min)
  })
})
