import { describe, expect, it } from 'vitest'
import { PART_GEOMETRIES } from './partStyles'

function vertices(type: keyof typeof PART_GEOMETRIES): { x: number; y: number; z: number }[] {
  const pos = PART_GEOMETRIES[type].getAttribute('position')
  return Array.from({ length: pos.count }, (_, i) => ({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) }))
}

describe('mechanical part geometries', () => {
  it('opens the gripper fingers as a V instead of crossing them', () => {
    // Above the wrist each finger keeps to its own side, further out toward the tip.
    const upper = vertices('claw').filter((v) => v.y > 0.4)
    expect(Math.min(...upper.map((v) => Math.abs(v.x)))).toBeGreaterThan(0.1)
    const tips = upper.filter((v) => v.y > 0.7)
    expect(Math.max(...tips.map((v) => Math.abs(v.x)))).toBeGreaterThan(0.3)
  })

  it('shades the hydraulic barrel with crisp machined corners, not rounded ones', () => {
    const normal = PART_GEOMETRIES.piston.getAttribute('normal')
    for (let i = 0; i < normal.count; i++) {
      // Every face of a turned barrel is either a flat shoulder or a straight wall.
      const ny = Math.abs(normal.getY(i)) / Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))
      expect(ny < 1e-6 || ny > 1 - 1e-6).toBe(true)
    }
  })
})
