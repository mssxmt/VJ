import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { MachineConfig, MachinePart, PartPose } from '../generate'
import { generatePattern } from '../patternGenerators'

const base: MachineConfig = {
  pattern: 'station', seed: 42, complexity: 0.6, partCount: 72, symmetry: 2, scaleSpread: 0.5,
}
// The generic suite's seeds plus the Deep Sea and Graphite Spine presets.
const SEEDS = [1, 42, 777, 2024, 5150, 9998, 2391, 4420]
const BUDGETS = [18, 40, 72, 80, 120]
const Y = new THREE.Vector3(0, 1, 0)

const vec = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2])
const quat = (r: readonly number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'XYZ'))
const posesOf = (p: MachinePart): PartPose[] => p.poses ?? [{ position: p.position, rotation: p.rotation }]
const BAYS = new Set(['stnTruss', 'stnSegment'])

/** The station's own frame, read back from its parts: truss axis, centre
 *  and the side the module stack hangs on. */
function frameOf(parts: MachinePart[]) {
  const bays = parts.filter((p) => BAYS.has(p.type))
  const first = vec(bays[0].position)
  const last = vec(bays[bays.length - 1].position)
  const dir = last.clone().sub(first).normalize()
  const center = first.clone().add(last).multiplyScalar(0.5)
  const along = (p: THREE.Vector3) => p.clone().sub(center).dot(dir)
  const offAxis = (p: THREE.Vector3) => p.clone().sub(center).sub(dir.clone().multiplyScalar(along(p)))
  const core = vec(parts.find((p) => p.type === 'stnNode')!.position)
  const up = offAxis(core).negate().normalize()
  const halfHeight = bays[0].scale[1] / 2
  const halfLength = bays.reduce((a, b) => Math.max(a, Math.abs(along(vec(b.position))) + b.scale[0] / 2), 0)
  return { dir, center, along, offAxis, up, halfHeight, halfLength }
}

/** Angle of q relative to q0 about the part's own Y; null if not a pure Y turn. */
function turnAboutY(q0: THREE.Quaternion, q: THREE.Quaternion): number | null {
  const rel = q0.clone().invert().multiply(q)
  if (Y.clone().applyQuaternion(rel).dot(Y) < 1 - 1e-6) return null
  const x = new THREE.Vector3(1, 0, 0).applyQuaternion(rel)
  return Math.atan2(-x.z, x.x)
}

const isStep = (angle: number, step: number) => {
  const k = angle / step
  return Math.abs(k - Math.round(k)) < 1e-6
}

function segmentDistance(a0: THREE.Vector3, a1: THREE.Vector3, b0: THREE.Vector3, b1: THREE.Vector3): number {
  const a = new THREE.Line3(a0, a1)
  const b = new THREE.Line3(b0, b1)
  let best = Infinity
  const tmp = new THREE.Vector3()
  for (let i = 0; i <= 40; i++) {
    const p = a.at(i / 40, new THREE.Vector3())
    best = Math.min(best, b.closestPointToPoint(p, true, tmp).distanceTo(p))
  }
  return best
}

function each(fn: (parts: MachinePart[], seed: number, partCount: number) => void) {
  for (const partCount of BUDGETS) {
    for (const seed of SEEDS) fn(generatePattern({ ...base, seed, partCount }).children, seed, partCount)
  }
}

describe('station grammar', () => {
  it('builds a truss with a module stack, solar wings, radiators and an arm at the preset budgets', () => {
    for (const partCount of [72, 80]) {
      for (const seed of SEEDS) {
        const parts = generatePattern({ ...base, seed, partCount }).children
        const count = (t: string) => parts.filter((p) => p.type === t).length
        expect(count('stnTruss') + count('stnSegment')).toBeGreaterThanOrEqual(7)
        expect(count('stnNode')).toBeGreaterThanOrEqual(1)
        expect(parts.filter((p) => p.type === 'stnModule' && p.poses).length).toBeGreaterThanOrEqual(2)
        expect(count('stnWing')).toBe(4)
        expect(count('stnRadiator')).toBeGreaterThanOrEqual(2)
        expect(count('claw')).toBe(1)
      }
    }
  })

  it('docks every module at a node port in every pose, each module on ports of its own', () => {
    each((parts) => {
      const nodes = parts.filter((p) => p.type === 'stnNode')
      const owner = new Map<string, number>()
      for (const m of parts.filter((p) => p.type === 'stnModule' && p.poses)) {
        const own = new Set<string>()
        for (const pose of posesOf(m)) {
          const axis = Y.clone().applyQuaternion(quat(pose.rotation))
          const inner = vec(pose.position).sub(axis.clone().multiplyScalar(m.scale[1] / 2))
          const node = nodes.find((n) => {
            const off = inner.clone().sub(vec(n.position))
            return Math.abs(off.length() - n.scale[0] / 2) < 1e-6 && off.normalize().dot(axis) > 1 - 1e-6
          })
          expect(node).toBeDefined()
          const key = inner.toArray().map((x) => x.toFixed(4)).join()
          expect(own.has(key)).toBe(false)
          own.add(key)
          expect(owner.get(key) ?? m.id).toBe(m.id)
          owner.set(key, m.id)
        }
      }
    })
  })

  it('never lets two modules meet, whatever ports they hop to', () => {
    each((parts) => {
      const ends = parts.filter((p) => p.type === 'stnModule').map((m) => ({
        r: m.scale[0] / 2,
        segs: posesOf(m).map((pose) => {
          const axis = Y.clone().applyQuaternion(quat(pose.rotation)).multiplyScalar(m.scale[1] / 2)
          return [vec(pose.position).sub(axis), vec(pose.position).add(axis)] as const
        }),
      }))
      for (let i = 0; i < ends.length; i++) {
        for (let j = i + 1; j < ends.length; j++) {
          for (const [a0, a1] of ends[i].segs) {
            for (const [b0, b1] of ends[j].segs) {
              expect(segmentDistance(a0, a1, b0, b1)).toBeGreaterThan(ends[i].r + ends[j].r)
            }
          }
        }
      }
    })
  })

  it('keeps the module stack under the truss and out of the wings sweep in every pose', () => {
    each((parts) => {
      const f = frameOf(parts)
      const wingInner = Math.min(...parts.filter((p) => p.type === 'stnWing').map((w) => Math.abs(f.along(vec(w.position))) - w.scale[0] / 2))
      for (const m of parts.filter((p) => p.type === 'stnModule')) {
        const r = m.scale[0] / 2
        for (const pose of posesOf(m)) {
          const axis = Y.clone().applyQuaternion(quat(pose.rotation)).multiplyScalar(m.scale[1] / 2)
          for (const end of [vec(pose.position).sub(axis), vec(pose.position).add(axis)]) {
            expect(f.offAxis(end).dot(f.up) + r).toBeLessThan(-f.halfHeight)
            if (Number.isFinite(wingInner)) expect(Math.abs(f.along(end)) + r).toBeLessThan(wingInner)
          }
        }
      }
    })
  })

  it('turns radiators on their joints only, by whole 30° steps that all look different', () => {
    each((parts) => {
      const joints = parts.filter((p) => p.type === 'flange').map((j) => vec(j.position))
      for (const panel of parts.filter((p) => p.type === 'stnRadiator')) {
        const poses = posesOf(panel)
        expect(poses.length).toBeGreaterThanOrEqual(3)
        const q0 = quat(poses[0].rotation)
        const axis = Y.clone().applyQuaternion(q0)
        const center = vec(poses[0].position)
        // The panel turns about the axis through its joint.
        expect(joints.some((j) => j.clone().sub(center).cross(axis).length() < 1e-6)).toBe(true)
        const steps = new Set<number>()
        for (const pose of poses) {
          expect(vec(pose.position).distanceTo(center)).toBeLessThan(1e-6)
          const angle = turnAboutY(q0, quat(pose.rotation))
          expect(angle).not.toBeNull()
          expect(isStep(angle!, Math.PI / 6)).toBe(true)
          // A flat panel half a turn on is the same panel.
          steps.add(((Math.round(angle! / (Math.PI / 6)) % 6) + 6) % 6)
        }
        expect(steps.size).toBe(poses.length)
      }
    })
  })

  it('feathers the solar wings about their masts while one alpha joint turns them about the truss', () => {
    each((parts) => {
      const f = frameOf(parts)
      const wings = parts.filter((p) => p.type === 'stnWing')
      const groups = new Set(wings.map((w) => w.spin?.group))
      expect(groups.size).toBe(1)
      for (const w of wings) {
        expect(Math.abs(vec(w.spin!.axis).dot(f.dir))).toBeGreaterThan(1 - 1e-6)
        // The root sits on the truss axis, so the spin turns it in place.
        expect(f.offAxis(vec(w.position)).length()).toBeLessThan(1e-6)
        const poses = posesOf(w)
        expect(poses.length).toBeGreaterThanOrEqual(3)
        const q0 = quat(poses[0].rotation)
        const steps = new Set<number>()
        for (const pose of poses) {
          expect(vec(pose.position).distanceTo(vec(w.position))).toBeLessThan(1e-6)
          const angle = turnAboutY(q0, quat(pose.rotation))
          expect(angle).not.toBeNull()
          expect(isStep(angle!, Math.PI / 6)).toBe(true)
          steps.add(((Math.round(angle! / (Math.PI / 6)) % 6) + 6) % 6)
        }
        expect(steps.size).toBe(poses.length)
      }
    })
  })

  it('moves the arm between its own stations on the truss, clear of every radiator', () => {
    each((parts, seed, partCount) => {
      const f = frameOf(parts)
      const carriage = parts.find((p) => p.type === 'stnCarriage')
      if (!carriage) {
        expect(partCount).toBeLessThan(40)
        return
      }
      const arm = parts.filter((p) => p.poseLink === carriage.poseLink)
      expect(arm.some((p) => p.type === 'claw')).toBe(true)
      const radiators = parts.filter((p) => p.type === 'flange').map((j) => f.along(vec(j.position)))
      const stations = new Set<string>()
      for (const pose of posesOf(carriage)) {
        const at = vec(pose.position)
        // Riding the top face of the truss.
        expect(f.offAxis(at).dot(f.up)).toBeGreaterThan(f.halfHeight - 1e-6)
        expect(Math.abs(f.along(at))).toBeLessThan(f.halfLength)
        for (const x of radiators) expect(Math.abs(f.along(at) - x)).toBeGreaterThan(0.4)
        stations.add(f.along(at).toFixed(4))
      }
      expect(stations.size, `seed ${seed}`).toBe(posesOf(carriage).length)
      for (const p of arm) {
        for (const pose of posesOf(p)) {
          // Every arm part stays above the truss: nothing reaches into it.
          expect(f.offAxis(vec(pose.position)).dot(f.up)).toBeGreaterThan(f.halfHeight)
        }
      }
    })
  })

  it('moves every posed part in each of its alternate poses', () => {
    each((parts) => {
      for (const p of parts) {
        if (!p.poses) continue
        const q0 = quat(p.poses[0].rotation)
        for (const pose of p.poses.slice(1)) {
          const moved = vec(pose.position).distanceTo(vec(p.poses[0].position)) > 1e-4
          const turned = q0.angleTo(quat(pose.rotation)) > 1e-4
          expect(moved || turned).toBe(true)
        }
      }
    })
  })

  it('keeps its character across the role budgets of one world: a larger role grows the build-out, never a different station', () => {
    // partCount per role (src/presets/scenes.ts) for Deep Sea (4420) and Graphite Spine (2391).
    const ROLE_BUDGETS: Record<number, number[]> = { 4420: [18, 25, 72, 86, 101, 115], 2391: [20, 28, 80, 96, 112, 120] }
    const ofType = (list: MachinePart[], type: string) => list.filter((p) => p.type === type)
    const leafBands = (list: MachinePart[]) => ofType(list, 'stnModule').filter((p) => p.poses).map((p) => p.reactivity.band)
    for (const seed of SEEDS) {
      const builds = (ROLE_BUDGETS[seed] ?? ROLE_BUDGETS[4420]).map((partCount) => generatePattern({ ...base, seed, partCount }).children)
      for (let i = 1; i < builds.length; i++) {
        const [small, large] = [builds[i - 1], builds[i]]
        const wings = ofType(large, 'stnWing')
        expect(wings.length).toBe(ofType(small, 'stnWing').length)
        ofType(small, 'stnWing').forEach((w, k) => {
          expect(wings[k].scale).toEqual(w.scale)
          // A larger budget may add a feathering step, never change one.
          w.poses!.forEach((pose, j) => expect(wings[k].poses![j].rotation).toEqual(pose.rotation))
        })
        const panels = ofType(small, 'stnRadiator')
        if (panels.length > 0) expect(ofType(large, 'stnRadiator')[0].scale).toEqual(panels[0].scale)
        expect(ofType(large, 'stnRadiator').length).toBeGreaterThanOrEqual(panels.length)
        // Modules a larger role adds come after the shared ones, which keep their band.
        expect(leafBands(large).slice(0, leafBands(small).length)).toEqual(leafBands(small))
      }
    }
  })

  it('stays within the framing envelope in every pose', () => {
    each((parts) => {
      for (const p of parts) for (const pose of posesOf(p)) expect(vec(pose.position).length()).toBeLessThan(3.3)
    })
  })
})
