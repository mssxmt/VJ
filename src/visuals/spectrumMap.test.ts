import { describe, expect, it } from 'vitest'
import { bandLevel, binAt, foldedPosition } from './spectrumMap'

describe('spectrum mapping', () => {
  it('folds a ring so bass sits at index 0 and treble on the opposite side', () => {
    expect(foldedPosition(0, 48)).toBe(0)
    expect(foldedPosition(24, 48)).toBe(1)
    // neighbours of the seam mirror each other — no bass/treble jump
    expect(foldedPosition(1, 48)).toBeCloseTo(foldedPosition(47, 48))
    expect(foldedPosition(48, 48)).toBe(0)
    expect(foldedPosition(-1, 48)).toBeCloseTo(foldedPosition(1, 48))
    expect(foldedPosition(3, 1)).toBe(0)
  })

  it('maps positions onto valid bins, clamping out-of-range and NaN', () => {
    expect(binAt(0, 48)).toBe(0)
    expect(binAt(1, 48)).toBe(47)
    expect(binAt(0.5, 48)).toBe(24)
    expect(binAt(-2, 48)).toBe(0)
    expect(binAt(Number.NaN, 48)).toBe(0)
    expect(binAt(0.5, 0)).toBe(0)
  })

  it('averages a band of bins and never reads outside the spectrum', () => {
    const s = Float32Array.from([0, 1, 1, 0, 0.5, 0.5])
    expect(bandLevel(s, 1, 3)).toBe(1)
    expect(bandLevel(s, 4, 99)).toBe(0.5)
    expect(bandLevel(s, -5, 1)).toBe(0)
    expect(bandLevel(s, 2.2, 2.4)).toBe(1) // sub-bin ranges still read one bin
  })
})
