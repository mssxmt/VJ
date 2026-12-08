import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { MachineConfig, MachinePart, PartPose } from '../generate'
import { generatePattern } from '../patternGenerators'

const base: MachineConfig = {
  pattern: 'satellite', seed: 42, complexity: 0.6, partCount: 40, symmetry: 2, scaleSpread: 0.5,
}
// The generic suite's seeds plus Mercury Garden's and Dark Relay's.
const SEEDS = [1, 42, 777, 2024, 5150, 9998, 2244, 4651]
// Mercury Garden's roles (outro 10 .. drop 64), Dark Relay's (outro 12, intro 17,
// groove 48, wide 58, build 67, drop 77) and the generic extremes.
const BUDGETS = [4, 10, 12, 14, 17, 40, 48, 58, 64, 67, 77, 120]

const vec = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2])
const quat = (r: readonly number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'XYZ'))
const posesOf = (p: MachinePart): PartPose[] => p.poses ?? [{ position: p.position, rotation: p.rotation }]

/** World position of a part-local point (unit geometry) in pose `k`. */
function at(p: MachinePart, k: number, x: number, y: number, z: number): THREE.Vector3 {
  const pose = posesOf(p)[Math.min(k, posesOf(p).length - 1)]
  return new THREE.Vector3(x, y, z).multiply(vec(p.scale)).applyQuaternion(quat(pose.rotation)).add(vec(pose.position))
}

function build(seed: number, partCount: number): MachinePart[] {
  return generatePattern({ ...base, seed, partCount }).children
}

function linkGroups(parts: MachinePart[]): MachinePart[][] {
  const groups = new Map<number, MachinePart[]>()
  for (const p of parts) {
    if (p.poseLink === undefined) continue
    groups.set(p.poseLink, [...(groups.get(p.poseLink) ?? []), p])
  }
  return [...groups.values()]
}

const wings = (parts: MachinePart[]) => linkGroups(parts).filter((g) => g.some((p) => p.type === 'satYoke'))

function toSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  return new THREE.Line3(a, b).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p)
}

/** Points on each part's working surfaces: what must never sink into the bus. */
function samples(p: MachinePart, k: number): THREE.Vector3[] {
  const box = (hy: number) =>
    [-0.5, 0.5].flatMap((x) => [-hy, hy].flatMap((y) => [-0.5, 0.5].map((z) => at(p, k, x, y, z))))
  const ring = (r: number, y: number) =>
    Array.from({ length: 12 }, (_, i) => at(p, k, Math.cos((i / 12) * Math.PI * 2) * r, y, Math.sin((i / 12) * Math.PI * 2) * r))
  switch (p.type) {
    case 'satPanel': return box(0.02)
    case 'satRadiator': return box(0.03)
    case 'satDish': return [...ring(0.52, 0.2), at(p, k, 0, 0.32, 0)]
    case 'satThruster': return ring(0.42, -0.5)
    case 'satYoke': return [at(p, k, 0.5, 0, -0.5), at(p, k, 0.5, 0, 0.5)]
    default: return []
  }
}

/** The bus and its decks as boxes in their own frames, shrunk by a contact margin. */
function hull(parts: MachinePart[]) {
  return parts
    .filter((p) => p.type === 'satBus' || p.type === 'satDeck')
    .map((p) => {
      const inv = quat(p.rotation).invert()
      const half = vec(p.scale).multiplyScalar(0.5).subScalar(0.01)
      return (q: THREE.Vector3) => {
        const l = q.clone().sub(vec(p.position)).applyQuaternion(inv)
        return Math.abs(l.x) < half.x && Math.abs(l.y) < half.y && Math.abs(l.z) < half.z
      }
    })
}

function samePose(a: PartPose, b: PartPose): boolean {
  const dq = quat(a.rotation).angleTo(quat(b.rotation))
  return vec(a.position).distanceTo(vec(b.position)) < 1e-4 && dq < 1e-4
}

describe('satellite grammar', () => {
  it('keeps every solar panel hinged to its yoke or the panel before it, in every pose', () => {
    let checked = 0
    for (const seed of SEEDS) {
      for (const budget of BUDGETS) {
        for (const wing of wings(build(seed, budget))) {
          const hosts = wing.filter((m) => m.type === 'satYoke' || m.type === 'satPanel')
          for (let k = 0; k < posesOf(wing[0]).length; k++) {
            for (const panel of wing.filter((m) => m.type === 'satPanel')) {
              const a = at(panel, k, -0.5, 0, -0.5)
              const b = at(panel, k, -0.5, 0, 0.5)
              const hinged = hosts.some((h) => {
                if (h === panel) return false
                const c = at(h, k, 0.5, 0, -0.5)
                const d = at(h, k, 0.5, 0, 0.5)
                return toSegment(a, c, d) < 1e-4 && toSegment(b, c, d) < 1e-4
              })
              expect(hinged, `seed ${seed} budget ${budget} pose ${k}`).toBe(true)
              checked++
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100)
  })

  it('deploys every wing flat at home (pose 0), the shape it reforms to', () => {
    for (const seed of SEEDS) {
      for (const wing of wings(build(seed, 64))) {
        const yoke = wing.find((m) => m.type === 'satYoke')!
        const normal = at(yoke, 0, 0, 1, 0).sub(at(yoke, 0, 0, 0, 0)).normalize()
        for (const panel of wing.filter((m) => m.type === 'satPanel')) {
          const n = at(panel, 0, 0, 1, 0).sub(at(panel, 0, 0, 0, 0)).normalize()
          expect(Math.abs(n.dot(normal))).toBeGreaterThan(0.9999)
        }
      }
    }
  })

  it('moves each wing as one rigid block: one poseLink, one cohort', () => {
    for (const seed of SEEDS) {
      for (const wing of wings(build(seed, 64))) {
        expect(new Set(wing.map((m) => m.cohort)).size).toBe(1)
        expect(wing[0].cohort).toBeDefined()
      }
    }
  })

  it('moves every member of a linked assembly on every pose switch', () => {
    for (const seed of SEEDS) {
      for (const budget of BUDGETS) {
        for (const group of linkGroups(build(seed, budget))) {
          for (const m of group) {
            const poses = posesOf(m)
            for (let i = 0; i < poses.length; i++) {
              for (let j = i + 1; j < poses.length; j++) {
                expect(samePose(poses[i], poses[j]), `seed ${seed} ${m.type} poses ${i}/${j}`).toBe(false)
              }
            }
          }
        }
      }
    }
  })

  it('never sinks a panel, radiator, dish or nozzle into the bus or its decks, in any pose', () => {
    for (const seed of SEEDS) {
      for (const budget of BUDGETS) {
        const parts = build(seed, budget)
        const inside = hull(parts)
        for (const p of parts) {
          for (let k = 0; k < posesOf(p).length; k++) {
            for (const q of samples(p, k)) {
              expect(inside.some((f) => f(q)), `seed ${seed} budget ${budget} ${p.type} pose ${k}`).toBe(false)
            }
          }
        }
      }
    }
  })

  it('keeps the dish on its boom while it re-aims', () => {
    let dishes = 0
    for (const seed of SEEDS) {
      for (const budget of BUDGETS) {
        const parts = build(seed, budget)
        const tips = parts.filter((p) => p.type === 'satBoom').map((b) => at(b, 0, 0, 0.5, 0))
        for (const dish of parts.filter((p) => p.type === 'satDish')) {
          dishes++
          const reach = dish.scale[0] * 0.6
          const mounts = tips.filter((t) => posesOf(dish).every((_, k) => at(dish, k, 0, 0, 0).distanceTo(t) < reach))
          expect(mounts.length, `seed ${seed} budget ${budget}`).toBeGreaterThan(0)
          expect(posesOf(dish).length).toBeGreaterThanOrEqual(3)
        }
      }
    }
    expect(dishes).toBeGreaterThan(SEEDS.length * 4)
  })

  it('reads as a satellite from the smallest budget up: bus, then two wings, then the dish', () => {
    for (const seed of SEEDS) {
      const tiny = build(seed, 4)
      expect(tiny.some((p) => p.type === 'satBus')).toBe(true)
      expect(tiny.some((p) => p.type === 'satPanel')).toBe(true)
      const outro = build(seed, 10)
      expect(outro.some((p) => p.type === 'satDish')).toBe(true)
      const ws = wings(outro)
      expect(ws.length).toBeGreaterThanOrEqual(2)
      for (const w of ws) expect(w.some((m) => m.type === 'satPanel')).toBe(true)
    }
  })

  it('spends large budgets on more wing, not only on surface detail', () => {
    for (const seed of SEEDS) {
      const count = (budget: number) => build(seed, budget).filter((p) => p.type === 'satPanel').length
      expect(count(64)).toBeGreaterThan(count(14))
      expect(count(120)).toBeGreaterThan(count(40))
    }
  })
})
