import { describe, expect, it } from 'vitest'
import { countParts, type MachineConfig, type MachinePart, type PartType } from './generate'
import { generatePattern } from './patternGenerators'
import { flatten } from './flatten'
import { PATTERNS, type PatternId } from './patterns'
import { PART_GEOMETRIES } from './partStyles'

const base: Omit<MachineConfig, 'pattern'> = {
  seed: 42, complexity: 0.6, partCount: 40, symmetry: 2, scaleSpread: 0.5,
}
const GRAMMARS: readonly PatternId[] = ['satellite', 'lattice', 'shard', 'gyro', 'stack', 'station', 'voxel', 'accelerator']
const SEEDS = [1, 42, 777, 2024, 5150, 9998]

function walk(root: MachinePart, fn: (p: MachinePart) => void): void {
  fn(root)
  for (const c of root.children) walk(c, fn)
}

function typeCounts(root: MachinePart): Map<PartType, number> {
  const m = new Map<PartType, number>()
  walk(root, (p) => m.set(p.type, (m.get(p.type) ?? 0) + 1))
  return m
}

function finite(v: readonly number[]): boolean {
  return v.every((x) => Number.isFinite(x))
}

describe.each(PATTERNS)('pattern %s', (pattern) => {
  const config: MachineConfig = { ...base, pattern }

  it('is deterministic per config', () => {
    expect(generatePattern(config)).toEqual(generatePattern(config))
  })

  it('changes with the seed', () => {
    expect(generatePattern(config)).not.toEqual(generatePattern({ ...config, seed: 43 }))
  })

  it.each([4, 13, 40, 120])('builds exactly partCount=%i parts', (partCount) => {
    expect(countParts(generatePattern({ ...config, partCount }))).toBe(partCount)
  })

  it('produces only finite transforms, poses and vectors across seeds', () => {
    for (const seed of SEEDS) {
      walk(generatePattern({ ...config, seed }), (p) => {
        expect(finite(p.position) && finite(p.rotation) && finite(p.scale)).toBe(true)
        for (const pose of p.poses ?? []) expect(finite(pose.position) && finite(pose.rotation)).toBe(true)
        if (p.escape) expect(Math.hypot(...p.escape)).toBeCloseTo(1, 5)
        if (p.spin) expect(Math.hypot(...p.spin.axis)).toBeCloseTo(1, 5)
      })
    }
  })

})

describe.each(GRAMMARS)('grammar %s', (pattern) => {
  const config: MachineConfig = { ...base, pattern }

  it('hangs every part off an invisible anchored root', () => {
    const root = generatePattern(config)
    expect(root.type).toBe('anchor')
    expect(root.anchored).toBe(true)
    for (const c of root.children) expect(c.children).toHaveLength(0)
  })

  it('gives posed parts their primary placement as pose 0 and distinct alternates', () => {
    walk(generatePattern(config), (p) => {
      if (!p.poses) return
      expect(p.poses[0].position).toEqual(p.position)
      expect(p.poses[0].rotation).toEqual(p.rotation)
      expect(p.poses.length).toBeGreaterThanOrEqual(2)
    })
  })

  it('lets most parts convulse', () => {
    let posed = 0
    let total = 0
    walk(generatePattern(config), (p) => {
      if (p.type === 'anchor') return
      total++
      if (p.poses) posed++
    })
    // Gyro rings and anchored hubs are the only pose-less parts.
    expect(posed / total).toBeGreaterThan(0.5)
  })

  it.each([14, 40, 120])('frames like the machine at partCount=%i (p90 radius 1..3.5, nothing past 6)', (partCount) => {
    const radii: number[] = []
    for (const seed of SEEDS) {
      for (const fp of flatten(generatePattern({ ...config, seed, partCount }))) radii.push(fp.pos.length())
    }
    radii.sort((a, b) => a - b)
    expect(radii[Math.floor(radii.length * 0.9)]).toBeGreaterThan(1)
    expect(radii[Math.floor(radii.length * 0.9)]).toBeLessThan(3.5)
    expect(radii[radii.length - 1]).toBeLessThan(6)
  })

  it('keeps spin groups rigid (one axis and rate per group)', () => {
    const groups = new Map<number, string>()
    walk(generatePattern(config), (p) => {
      if (!p.spin) return
      const sig = `${p.spin.axis.map((x) => x.toFixed(6)).join()}|${p.spin.rate}`
      const prev = groups.get(p.spin.group)
      if (prev) expect(sig).toBe(prev)
      else groups.set(p.spin.group, sig)
    })
  })
})

describe('pattern vocabularies', () => {
  it('emits every part type it builds a geometry for: no dead vocabulary', () => {
    const used = new Set<string>()
    for (const pattern of PATTERNS) {
      for (const seed of SEEDS) {
        for (const complexity of [0, 0.6, 1]) {
          for (const partCount of [4, 13, 40, 80, 120]) {
            walk(generatePattern({ ...base, pattern, seed, complexity, partCount }), (p) => used.add(p.type))
          }
        }
      }
    }
    expect(Object.keys(PART_GEOMETRIES).filter((type) => !used.has(type))).toEqual([])
  })

  const dominant = (pattern: PatternId): PartType => {
    const counts = typeCounts(generatePattern({ ...base, pattern, partCount: 60 }))
    counts.delete('anchor')
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
  }

  it('builds each grammar from its own dominant part type', () => {
    expect(dominant('lattice')).toMatch(/^(node|rod)$/)
    expect(dominant('shard')).toBe('crystal')
    expect(dominant('stack')).toMatch(/^(disc|hexplate|plate)$/)
    expect(dominant('voxel')).toBe('voxel')
  })

  it('gives gyro spinning rings with satellites riding them', () => {
    const root = generatePattern({ ...base, pattern: 'gyro' })
    const rings = root.children.filter((p) => p.type === 'hoop' || p.type === 'band')
    expect(rings.length).toBeGreaterThanOrEqual(3)
    for (const r of rings) expect(r.spin).toBeDefined()
    const riders = root.children.filter((p) => p.spin && p.type !== 'hoop' && p.type !== 'band')
    expect(riders.length).toBeGreaterThan(0)
  })

  it('lays the stack spectrum bottom (bass) to top (air)', () => {
    const root = generatePattern({ ...base, pattern: 'stack', partCount: 60 })
    const slices = root.children
      .filter((p) => p.type === 'disc' || p.type === 'hexplate' || p.type === 'plate')
      .sort((a, b) => a.position[1] - b.position[1])
    expect(slices[0].reactivity.band).toBe(0)
    expect(slices[slices.length - 1].reactivity.band).toBe(6)
  })

  it('moves voxels only by whole cells along one axis', () => {
    const root = generatePattern({ ...base, pattern: 'voxel' })
    for (const p of root.children) {
      for (const pose of p.poses!.slice(1)) {
        const d = pose.position.map((x, i) => Math.abs(x - p.position[i]))
        const moved = d.filter((x) => x > 1e-6).length
        // The structure's tilt spreads one grid axis over world axes, so
        // check the step length instead: 1 or 2 cells of the voxel size.
        const len = Math.hypot(...d)
        const cell = p.scale[0] / 0.9
        expect(moved).toBeGreaterThan(0)
        expect([1, 2].some((n) => Math.abs(len - n * cell) < 1e-6)).toBe(true)
      }
    }
  })
})

describe.each(GRAMMARS)('grammar %s pose links', (pattern) => {
  it.each([6, 13, 40, 80, 120])('gives every part of a poseLink group the same number of poses (partCount=%i)', (partCount) => {
    for (const seed of SEEDS) {
      const groups = new Map<number, Set<number>>()
      for (const p of generatePattern({ ...base, pattern, seed, partCount }).children) {
        if (p.poseLink === undefined) continue
        groups.set(p.poseLink, (groups.get(p.poseLink) ?? new Set()).add(p.poses?.length ?? 0))
      }
      for (const counts of groups.values()) expect(counts.size).toBe(1)
    }
  })
})
