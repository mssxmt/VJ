import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { countParts, type MachineConfig, type MachinePart, type PartType } from './generate'
import { generatePattern } from './patternGenerators'
import { flatten } from './flatten'
import { PATTERNS, type PatternId } from './patterns'

const base: Omit<MachineConfig, 'pattern'> = {
  seed: 42, complexity: 0.6, partCount: 40, symmetry: 2, scaleSpread: 0.5,
}
const GRAMMARS: readonly PatternId[] = ['actuator', 'lattice', 'shard', 'gyro', 'stack', 'spine', 'voxel']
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

describe('mechanical actuator and spine', () => {
  const axisY = (rotation: readonly number[]) =>
    new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(rotation[0], rotation[1], rotation[2], 'XYZ'))
  const linked = (root: MachinePart) => {
    const groups = new Map<number, MachinePart[]>()
    for (const p of root.children) {
      if (p.poseLink === undefined) continue
      groups.set(p.poseLink, [...(groups.get(p.poseLink) ?? []), p])
    }
    return groups
  }
  const wholeSteps = (angle: number, step: number) => Math.abs(angle / step - Math.round(angle / step)) < 1e-6

  it('builds the actuator from a machined hub and jointed hydraulic arms', () => {
    const allowed = new Set<PartType>(['housing', 'flange', 'piston', 'rod', 'clevis', 'claw', 'spike', 'antenna', 'greeble', 'bolt'])
    for (const seed of SEEDS) {
      const root = generatePattern({ ...base, pattern: 'actuator', seed })
      const types = new Set(root.children.map((p) => p.type))
      for (const t of types) expect(allowed.has(t)).toBe(true)
      expect(types.has('housing') && types.has('piston') && types.has('clevis')).toBe(true)
    }
  })

  it('re-poses each actuator arm as one piece: joints bend in one plane by whole 22.5° steps and the arm stays mounted', () => {
    for (const seed of SEEDS) {
      const arms = linked(generatePattern({ ...base, pattern: 'actuator', seed }))
      expect(arms.size).toBeGreaterThan(0)
      for (const parts of arms.values()) {
        expect(new Set(parts.map((p) => p.poses?.length)).size).toBe(1)
        const barrels = parts.filter((p) => p.type === 'piston')
        const mount = (p: MachinePart, k: number) =>
          new THREE.Vector3(...p.poses![k].position).sub(axisY(p.poses![k].rotation).multiplyScalar(p.scale[1] / 2))
        for (let k = 0; k < barrels[0].poses!.length; k++) {
          const axes = barrels.map((p) => axisY(p.poses![k].rotation))
          const hinge = axes.length > 1 && axes[0].angleTo(axes[1]) > 1e-3 ? new THREE.Vector3().crossVectors(axes[0], axes[1]).normalize() : null
          for (let j = 1; j < axes.length; j++) {
            expect(wholeSteps(axes[j - 1].angleTo(axes[j]), Math.PI / 8)).toBe(true)
            if (hinge) expect(Math.abs(axes[j].dot(hinge))).toBeLessThan(1e-6)
          }
          expect(mount(barrels[0], k).distanceTo(mount(barrels[0], 0))).toBeLessThan(1e-6)
        }
      }
    }
  })

  it('bends the spine only at its knuckles, by whole 15° steps', () => {
    for (const seed of SEEDS) {
      const root = generatePattern({ ...base, pattern: 'spine', seed })
      const shafts = root.children.filter((p) => p.type === 'rod' && p.anchored)
      expect(shafts.length).toBeGreaterThanOrEqual(3)
      for (let i = 1; i < shafts.length; i++) {
        const angle = axisY(shafts[i - 1].rotation).angleTo(axisY(shafts[i].rotation))
        expect(angle).toBeGreaterThan(0.1)
        expect(wholeSteps(angle, Math.PI / 12)).toBe(true)
      }
      expect(root.children.filter((p) => p.type === 'clevis')).toHaveLength(shafts.length - 1)
    }
  })

  it('moves a spine disc and everything it carries as one rigid assembly', () => {
    for (const seed of SEEDS) {
      const root = generatePattern({ ...base, pattern: 'spine', seed, partCount: 60 })
      const assemblies = new Map<number, MachinePart[]>()
      for (const p of root.children) {
        if (p.cohort !== undefined) assemblies.set(p.cohort, [...(assemblies.get(p.cohort) ?? []), p])
      }
      expect(assemblies.size).toBeGreaterThan(0)
      for (const parts of assemblies.values()) {
        expect(parts.filter((p) => p.type === 'gear' || p.type === 'flange')).toHaveLength(1)
        const at = (p: MachinePart, k: number) => new THREE.Vector3(...p.poses![k].position)
        for (let k = 1; k < parts[0].poses!.length; k++) {
          for (let i = 0; i < parts.length; i++) {
            for (let j = i + 1; j < parts.length; j++) {
              expect(at(parts[i], k).distanceTo(at(parts[j], k))).toBeCloseTo(at(parts[i], 0).distanceTo(at(parts[j], 0)), 6)
            }
          }
        }
      }
    }
  })

  const SPINE_SEEDS = [...SEEDS, 2391, 4420]
  const discsOf = (root: MachinePart) => root.children.filter((p) => p.type === 'gear' || p.type === 'flange')
  const centre = (p: MachinePart, k: number) => new THREE.Vector3(...p.poses![k].position)

  it.each([40, 80, 120])('never lets two spine discs meet, whatever poses they take (partCount=%i)', (partCount) => {
    for (const seed of SPINE_SEEDS) {
      const discs = discsOf(generatePattern({ ...base, pattern: 'spine', seed, partCount }))
      expect(discs.length).toBeGreaterThan(2)
      for (let i = 0; i < discs.length; i++) {
        for (let j = i + 1; j < discs.length; j++) {
          const a = discs[i]
          const b = discs[j]
          for (let ka = 0; ka < a.poses!.length; ka++) {
            for (let kb = 0; kb < b.poses!.length; kb++) {
              // Linked parts always take the same pose.
              if (a.poseLink === b.poseLink && ka !== kb) continue
              // A flange is 0.25 thick (hub included), a gear 0.19.
              expect(centre(a, ka).distanceTo(centre(b, kb))).toBeGreaterThanOrEqual(0.25)
            }
          }
        }
      }
    }
  })

  it.each([40, 80, 120])('keeps every spine disc clear of the knuckles in every pose (partCount=%i)', (partCount) => {
    for (const seed of SPINE_SEEDS) {
      const root = generatePattern({ ...base, pattern: 'spine', seed, partCount })
      const pivots = root.children.filter((p) => p.type === 'clevis').map((p) => new THREE.Vector3(...p.position))
      for (const disc of discsOf(root)) {
        for (let k = 0; k < disc.poses!.length; k++) {
          const c = centre(disc, k)
          const axis = axisY(disc.poses![k].rotation)
          for (const pivot of pivots) {
            const offset = c.clone().sub(pivot)
            if (offset.length() > 0.9) continue
            // Knuckle block reaches 0.18 along a link, the disc 0.12 toward it.
            expect(Math.abs(offset.dot(axis))).toBeGreaterThanOrEqual(0.3)
          }
        }
      }
    }
  })

  it('indexes spine discs by a turn that is no symmetry of their teeth, bolts or carriers', () => {
    for (const seed of SPINE_SEEDS) {
      const root = generatePattern({ ...base, pattern: 'spine', seed, partCount: 80 })
      for (const disc of discsOf(root)) {
        const rest = new THREE.Quaternion().setFromEuler(new THREE.Euler(...disc.rotation, 'XYZ'))
        const turns = disc.poses!.slice(1).filter((pose) => centre(disc, 0).distanceTo(new THREE.Vector3(...pose.position)) < 1e-6)
        expect(turns.length).toBeGreaterThan(0)
        for (const pose of turns) {
          const angle = rest.angleTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(...pose.rotation, 'XYZ')))
          // 14 teeth, 8 bolt heads, carriers in 90° / 45° rings.
          const symmetry = disc.type === 'gear' ? (2 * Math.PI) / 14 : Math.PI / 4
          const phase = angle / symmetry - Math.round(angle / symmetry)
          expect(Math.abs(phase)).toBeGreaterThan(0.1)
          expect(Math.abs(angle / (Math.PI / 2) - Math.round(angle / (Math.PI / 2)))).toBeGreaterThan(0.1)
        }
      }
    }
  })

  it.each([6, 7, 8, 40, 120])('moves every part of an actuator arm in every alternate pose (partCount=%i)', (partCount) => {
    for (const seed of SEEDS) {
      for (const parts of linked(generatePattern({ ...base, pattern: 'actuator', seed, partCount })).values()) {
        for (const p of parts) {
          const poses = p.poses!.map((pose) => [...pose.position, ...pose.rotation])
          for (let a = 0; a < poses.length; a++) {
            for (let b = a + 1; b < poses.length; b++) {
              expect(Math.max(...poses[a].map((x, i) => Math.abs(x - poses[b][i])))).toBeGreaterThan(1e-3)
            }
          }
        }
      }
    }
  })

  it.each([24, 40, 56, 64, 120])('keeps actuator arms out of the turning flange in every pose (partCount=%i)', (partCount) => {
    for (const seed of [...SEEDS, 2244, 11, 12, 13]) {
      const root = generatePattern({ ...base, pattern: 'actuator', seed, partCount })
      const housing = root.children.find((p) => p.type === 'housing')!
      const flange = root.children.find((p) => p.type === 'flange' && p.spin)
      if (!flange) continue
      // Flange profile spans y -0.06..0.13 and radius 0.5 (unit), scaled.
      const reach = flange.scale[0] / 2
      const lo = -0.06 * flange.scale[1]
      const hi = 0.13 * flange.scale[1]
      const shell = housing.scale[0] / 2
      for (const p of root.children) {
        if ((p.type !== 'piston' && p.type !== 'rod') || !p.poses) continue
        const r = p.scale[0] / 2
        for (const pose of p.poses) {
          const axis = axisY(pose.rotation)
          for (let s = -0.5; s <= 0.5; s += 0.05) {
            const q = new THREE.Vector3(...pose.position).add(axis.clone().multiplyScalar(s * p.scale[1]))
            const radial = Math.hypot(q.x, q.z)
            const inside = radial > shell && radial < reach + r && q.y > lo - r && q.y < hi + r
            expect(inside).toBe(false)
          }
        }
      }
    }
  })

  it.each([40, 64, 120])('bolts each actuator housing stud on its own spot (partCount=%i)', (partCount) => {
    for (const seed of SEEDS) {
      const root = generatePattern({ ...base, pattern: 'actuator', seed, partCount })
      const spots = root.children.filter((p) => p.type === 'bolt').map((p) => p.position.map((x) => x.toFixed(4)).join())
      expect(new Set(spots).size).toBe(spots.length)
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
