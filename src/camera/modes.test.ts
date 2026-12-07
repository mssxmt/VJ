import { describe, expect, it } from 'vitest'
import { CAMERA_MODES, cameraModeFromValue, cameraPose } from './modes'

const TIMES = [0, 1.7, 13, 60, 377, 3600]

describe('camera modes', () => {
  it('maps any param value onto a mode, clamping and rounding', () => {
    expect(cameraModeFromValue(0)).toBe('orbit')
    expect(cameraModeFromValue(2.4)).toBe('top')
    expect(cameraModeFromValue(99)).toBe('low')
    expect(cameraModeFromValue(-3)).toBe('orbit')
    expect(cameraModeFromValue(Number.NaN)).toBe('orbit')
  })

  it('keeps every pose finite, off the pole and above the floor at any time and height', () => {
    for (const mode of CAMERA_MODES) {
      for (const t of TIMES) {
        for (const h of [-1, 0, 1, 5, Number.NaN]) {
          const pose = cameraPose(mode, t, h)
          expect(pose.phi).toBeGreaterThan(0.05)
          expect(pose.phi).toBeLessThan(Math.PI / 2)
          expect(Number.isFinite(pose.radiusScale) && pose.radiusScale > 0.5).toBe(true)
          expect(pose.target.every(Number.isFinite)).toBe(true)
        }
      }
    }
  })

  it('top looks down, low sits near the horizon, orbit is the classic three-quarter view', () => {
    for (const t of TIMES) {
      expect(cameraPose('top', t, 0).phi).toBeLessThan(0.3)
      expect(cameraPose('low', t, 0).phi).toBeGreaterThan(1.3)
    }
    expect(cameraPose('orbit', 5, 0).phi).toBeCloseTo(1.05)
  })

  it('raising height lifts the camera in every mode', () => {
    for (const mode of CAMERA_MODES) {
      expect(cameraPose(mode, 10, 0.8).phi).toBeLessThan(cameraPose(mode, 10, -0.8).phi)
    }
  })

  it('drift wanders over time while orbit holds still', () => {
    const drift = TIMES.map((t) => cameraPose('drift', t, 0).phi)
    expect(Math.max(...drift) - Math.min(...drift)).toBeGreaterThan(0.15)
    const orbit = TIMES.map((t) => cameraPose('orbit', t, 0).phi)
    expect(Math.max(...orbit) - Math.min(...orbit)).toBe(0)
  })
})
