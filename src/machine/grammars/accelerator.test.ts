import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { MachineConfig, MachinePart, PartPose } from '../generate'
import { generatePattern } from '../patternGenerators'
import { PART_GEOMETRIES, type RenderedPartType } from '../partStyles'
import { BARREL_HALF, ENDCAP_OPEN, LIFT, RETRACT, SECTOR_OPEN } from './accelerator'
import { ACCELERATOR_GEOMETRIES } from './acceleratorParts'

const base: MachineConfig = {
  pattern: 'accelerator', seed: 42, complexity: 0.6, partCount: 100, symmetry: 1, scaleSpread: 0.5,
}
// The generic suite's seeds plus the Neon Architecture and Cherenkov presets.
const SEEDS = [1, 42, 777, 2024, 5150, 9998, 3310, 9281]
// Both accelerator worlds play at 100; their roles go from 25 (outro) to 120.
const BUDGETS = [14, 25, 29, 35, 60, 100, 120]
// The worlds' roles (presets/scenes.ts scaling partCount 100):
// outro 25, intro 35, groove/break/detail 100, build/drop/wide 120.
const ROLE_BUDGETS = [25, 35, 100, 120]
const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)

const vec = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2])
const quat = (r: readonly number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'XYZ'))
const posesOf = (p: MachinePart): PartPose[] => p.poses ?? [{ position: p.position, rotation: p.rotation }]
const localAxis = (r: readonly number[], a: THREE.Vector3) => a.clone().applyQuaternion(quat(r))
const sameTurn = (a: readonly number[], b: readonly number[]) => Math.abs(quat(a).dot(quat(b))) > 1 - 1e-9
const isMainDipole = (p: MachinePart) => p.type === 'accDipole' && p.scale[0] > 0.45
const DETECTOR = new Set(['accSector', 'accMuon', 'accEndcap'])

function each(fn: (parts: MachinePart[], seed: number, partCount: number) => void) {
  for (const partCount of BUDGETS) {
    for (const seed of SEEDS) fn(generatePattern({ ...base, seed, partCount }).children, seed, partCount)
  }
}

/** The main ring's normal: the spin axis of the bunches circulating in it. */
function ringNormal(parts: MachinePart[]): THREE.Vector3 | null {
  const bunch = parts.find((p) => p.type === 'accBunch' && p.spin?.group === 0)
  return bunch ? vec(bunch.spin!.axis) : null
}

/** Distance from point p to the axis of a 'pipe' part (its local Y), or
 *  Infinity when p lies beyond the pipe's ends. */
function offPipe(pipe: MachinePart, p: THREE.Vector3): number {
  const c = vec(pipe.position)
  const dir = localAxis(pipe.rotation, Y)
  const s = p.clone().sub(c).dot(dir)
  if (Math.abs(s) > pipe.scale[1] / 2 + 1e-9) return Infinity
  return p.clone().sub(c).sub(dir.multiplyScalar(s)).length()
}

describe('accelerator grammar', () => {
  it('builds a magnet ring, a detector, circulating bunches and RF plant at the Neon Architecture budgets', () => {
    for (const seed of SEEDS) {
      for (const partCount of [100, 120]) {
        const parts = generatePattern({ ...base, seed, partCount }).children
        const count = (t: string) => parts.filter((p) => p.type === t).length
        expect(parts.filter(isMainDipole).length).toBeGreaterThanOrEqual(10)
        expect(count('accSector')).toBe(8)
        expect(count('accMuon')).toBe(8)
        expect(count('accEndcap')).toBe(4)
        expect(count('accTracker')).toBe(1)
        expect(parts.filter((p) => p.type === 'accBunch' && p.spin).length).toBeGreaterThanOrEqual(6)
        expect(count('accQuadHalf')).toBeGreaterThanOrEqual(10)
        expect(count('accCavity')).toBeGreaterThanOrEqual(2)
        expect(count('accKlystron')).toBe(count('accCavity'))
        // The booster ring: smaller dipoles of its own.
        expect(parts.filter((p) => p.type === 'accDipole' && !isMainDipole(p)).length).toBe(6)
      }
      const intro = generatePattern({ ...base, seed, partCount: 35 }).children
      expect(intro.filter(isMainDipole).length).toBeGreaterThanOrEqual(6)
      expect(intro.filter((p) => p.type === 'accSector').length).toBe(8)
      // The detector is the ring's identity: even the Outro keeps it.
      const outro = generatePattern({ ...base, seed, partCount: 25 }).children
      expect(outro.filter((p) => p.type === 'accTracker')).toHaveLength(1)
      expect(outro.filter((p) => p.type === 'accSector')).toHaveLength(8)
      expect(outro.filter(isMainDipole).length).toBeGreaterThanOrEqual(4)
      expect(outro.filter((p) => p.type === 'accBunch').length).toBeGreaterThanOrEqual(2)
    }
  })

  it('keeps every main-ring dipole on the ring path, moving only by retracting off the beam and then lifting', () => {
    each((parts) => {
      const n = ringNormal(parts)
      if (!n) return
      const dipoles = parts.filter(isMainDipole)
      const radius = (p: THREE.Vector3) => p.clone().sub(n.clone().multiplyScalar(p.dot(n))).length()
      for (const d of dipoles) {
        const home = vec(d.position)
        expect(Math.abs(home.dot(n))).toBeLessThan(1e-6)
        expect(radius(home)).toBeCloseTo(radius(vec(dipoles[0].position)), 6)
        const out = home.clone().sub(n.clone().multiplyScalar(home.dot(n))).normalize()
        const tangent = new THREE.Vector3().crossVectors(out, n)
        // Its beam axis (local X) runs along the ring.
        expect(Math.abs(localAxis(d.rotation, X).dot(tangent))).toBeGreaterThan(1 - 1e-9)
        for (const pose of posesOf(d)) {
          expect(sameTurn(pose.rotation, d.rotation)).toBe(true)
          const move = vec(pose.position).sub(home)
          expect(Math.abs(move.dot(tangent))).toBeLessThan(1e-6)
          const inward = -move.dot(out)
          const up = move.dot(n)
          expect([0, RETRACT].some((v) => Math.abs(inward - v) < 1e-6)).toBe(true)
          expect([0, LIFT].some((v) => Math.abs(up - v) < 1e-6)).toBe(true)
          // Lifting with the beam still in the gap would hit the lower jaw.
          if (up > 1e-6) expect(inward).toBeGreaterThan(RETRACT - 1e-6)
        }
      }
    })
  })

  it('splits every quadrupole symmetrically about the beam pipe it is threaded on', () => {
    each((parts) => {
      const pipes = parts.filter((p) => p.type === 'pipe')
      const pairs = new Map<number, MachinePart[]>()
      for (const q of parts.filter((p) => p.type === 'accQuadHalf')) {
        expect(q.poseLink).toBeDefined()
        pairs.set(q.poseLink!, [...(pairs.get(q.poseLink!) ?? []), q])
      }
      for (const [a, b] of pairs.values()) {
        expect(b).toBeDefined()
        const centre = vec(a.position).add(vec(b.position)).multiplyScalar(0.5)
        expect(Math.min(...pipes.map((p) => offPipe(p, centre)))).toBeLessThan(1e-6)
        const upA = localAxis(a.rotation, Y)
        expect(localAxis(b.rotation, Y).dot(upA)).toBeCloseTo(-1, 9)
        const pa = posesOf(a)
        const pb = posesOf(b)
        expect(pa.length).toBe(pb.length)
        let gap = -1
        pa.forEach((pose, k) => {
          const mid = vec(pose.position).add(vec(pb[k].position)).multiplyScalar(0.5)
          expect(mid.distanceTo(centre)).toBeLessThan(1e-6)
          const open = vec(pose.position).sub(centre)
          expect(open.clone().cross(upA).length()).toBeLessThan(1e-6)
          expect(open.dot(upA)).toBeGreaterThan(gap)
          gap = open.dot(upA)
        })
      }
    })
  })

  it('opens the detector as one assembly, every piece moving straight out of the others', () => {
    each((parts, _seed, partCount) => {
      const tracker = parts.find((p) => p.type === 'accTracker')
      if (partCount >= 25) expect(tracker).toBeDefined()
      if (!tracker) return
      const centre = vec(tracker.position)
      const beam = localAxis(tracker.rotation, Y)
      const pieces = parts.filter((p) => DETECTOR.has(p.type))
      for (const p of pieces) expect(p.poseLink).toBeDefined()
      expect(new Set(pieces.map((p) => p.poseLink)).size).toBe(1)
      for (const p of pieces) expect(posesOf(p)).toHaveLength(SECTOR_OPEN.length)
      const sectors = pieces.filter((p) => p.type === 'accSector')
      for (const p of pieces) {
        const out = localAxis(p.rotation, X)
        const open = p.type === 'accEndcap' ? ENDCAP_OPEN : SECTOR_OPEN
        posesOf(p).forEach((pose, k) => {
          expect(sameTurn(pose.rotation, p.rotation)).toBe(true)
          const move = vec(pose.position).sub(vec(p.position))
          expect(move.clone().sub(out.clone().multiplyScalar(open[k])).length()).toBeLessThan(1e-6)
        })
        if (p.type === 'accMuon') {
          // Each muon plate rides the sector behind it.
          expect(sectors.some((s) => localAxis(s.rotation, X).dot(out) > 1 - 1e-9)).toBe(true)
        }
      }
      // Barrel sectors and endcaps own separate slabs along the beam.
      for (const s of sectors) {
        expect(Math.abs(vec(s.position).sub(centre).dot(beam))).toBeLessThan(1e-6)
        expect(s.scale[1] / 2).toBeCloseTo(BARREL_HALF, 9)
      }
      for (const e of pieces.filter((p) => p.type === 'accEndcap')) {
        expect(Math.abs(vec(e.position).sub(centre).dot(beam)) - e.scale[1] / 2).toBeGreaterThan(BARREL_HALF + 0.01)
      }
    })
  })

  it('keeps the rest of the plant out of the space the opened detector sweeps', () => {
    each((parts) => {
      const tracker = parts.find((p) => p.type === 'accTracker')
      if (!tracker) return
      const centre = vec(tracker.position)
      const beam = localAxis(tracker.rotation, Y)
      const split = (p: THREE.Vector3) => {
        const d = p.clone().sub(centre)
        const s = d.dot(beam)
        return { s, lateral: d.sub(beam.clone().multiplyScalar(s)).length() }
      }
      // The swept space, slice by slice along the beam: the widest any
      // detector piece reaches across the beam axis in any pose.
      const SLICE = 0.02
      const reach = new Map<number, number>()
      for (const p of parts.filter((q) => DETECTOR.has(q.type))) {
        for (const pose of posesOf(p)) {
          for (const c of verticesOf(p, pose)) {
            const { s, lateral } = split(c)
            const k = Math.round(s / SLICE)
            reach.set(k, Math.max(reach.get(k) ?? 0, lateral))
          }
        }
      }
      const across = (s: number) => {
        const k = Math.round(s / SLICE)
        return Math.max(reach.get(k - 1) ?? 0, reach.get(k) ?? 0, reach.get(k + 1) ?? 0)
      }
      for (const p of parts) {
        // The beam line (pipes, bunches) threads the detector by design.
        if (DETECTOR.has(p.type) || ['accTracker', 'accBunch', 'pipe'].includes(p.type)) continue
        for (const pose of posesOf(p)) {
          for (const c of samplesOf(p, pose, 4)) {
            const { s, lateral } = split(c)
            expect(lateral).toBeGreaterThan(across(s))
          }
        }
      }
    })
  })

  it('circulates bunches round the main ring and the counter-rotating booster, on their circles in every pose', () => {
    each((parts, _seed, partCount) => {
      const groups = new Map<number, MachinePart[]>()
      for (const b of parts.filter((p) => p.type === 'accBunch')) {
        expect(b.spin).toBeDefined()
        groups.set(b.spin!.group, [...(groups.get(b.spin!.group) ?? []), b])
      }
      for (const bunches of groups.values()) {
        const axis = vec(bunches[0].spin!.axis)
        const height = (p: THREE.Vector3) => p.dot(axis)
        const radius = (p: THREE.Vector3) => p.clone().sub(axis.clone().multiplyScalar(height(p))).length()
        const p0 = vec(bunches[0].position)
        for (const b of bunches) {
          for (const pose of posesOf(b)) {
            expect(height(vec(pose.position))).toBeCloseTo(height(p0), 6)
            expect(radius(vec(pose.position))).toBeCloseTo(radius(p0), 6)
          }
        }
      }
      if (groups.has(0)) expect(Math.abs(height0(groups.get(0)!))).toBeLessThan(1e-6)
      if (partCount >= 25) {
        // The spin carries every bunch round its whole circle, and the whole
        // circle rides the beam line: the pipes, and the dipoles' axes where
        // the pipe is hidden in the gap. Inside the detector it is hidden.
        const line = [
          ...parts.filter((p) => p.type === 'pipe').map((p) => axisOf(p, Y)),
          ...parts.filter((p) => p.type === 'accDipole').map((p) => axisOf(p, X)),
        ]
        const hidden = detectorInterior(parts)
        for (const bunches of groups.values()) {
          const axis = vec(bunches[0].spin!.axis)
          const p0 = vec(bunches[0].position)
          const centre = axis.clone().multiplyScalar(p0.dot(axis))
          const arm = p0.clone().sub(centre)
          for (let i = 0; i < 720; i++) {
            const at = arm.clone().applyAxisAngle(axis, (i / 720) * Math.PI * 2).add(centre)
            if (hidden(at)) continue
            expect(Math.min(...line.map((l) => l.closestPointToPoint(at, true, new THREE.Vector3()).distanceTo(at)))).toBeLessThan(0.05)
          }
        }
      }
      if (groups.has(1)) expect(Math.sign(groups.get(1)![0].spin!.rate)).toBe(-Math.sign(groups.get(0)![0].spin!.rate))
    })
  })

  it('never scatters a bunch off its orbit: a bunch holds its pose or slides along its own tangent', () => {
    each((parts) => {
      for (const b of parts.filter((p) => p.type === 'accBunch')) {
        if (b.anchored) continue
        const axis = vec(b.spin!.axis)
        const escape = vec(b.escape!)
        expect(Math.abs(escape.dot(axis))).toBeLessThan(1e-6)
        for (const pose of posesOf(b)) {
          const at = vec(pose.position)
          const radial = at.clone().sub(axis.clone().multiplyScalar(at.dot(axis))).normalize()
          expect(Math.abs(escape.dot(radial))).toBeLessThan(1e-6)
        }
      }
    })
  })

  it('keeps its character across the role budgets of one world: a larger role grows the plant, never a different ring', () => {
    const axisOfGroup = (parts: MachinePart[], group: number) => {
      const b = parts.find((p) => p.type === 'accBunch' && p.spin?.group === group)
      return b ? vec(b.spin!.axis) : null
    }
    for (const seed of SEEDS) {
      const builds = ROLE_BUDGETS.map((partCount) => generatePattern({ ...base, seed, partCount }).children)
      const main = builds.map((parts) => axisOfGroup(parts, 0)!)
      for (const n of main) expect(n.toArray()).toEqual(main[0].toArray())
      // The booster tilts by the same step the same way (its hinge follows
      // the injection joint, which a larger ring moves by half a cell).
      const boosted = builds.filter((parts) => axisOfGroup(parts, 1))
      expect(boosted).toHaveLength(2)
      const [a, b] = boosted.map((parts) => axisOfGroup(parts, 1)!)
      expect(a.dot(main[0])).toBeCloseTo(b.dot(main[0]), 9)
      const tiltA = main[0].clone().cross(a)
      const tiltB = main[0].clone().cross(b)
      expect(tiltA.dot(tiltB)).toBeGreaterThan(0.99 * tiltA.length() * tiltB.length())
      // The RF straight stays on the same side of the detector.
      const sides = builds
        .filter((parts) => parts.some((p) => p.type === 'accCavity'))
        .map((parts) => {
          const d = vec(parts.find((p) => p.type === 'accTracker')!.position)
          const c = vec(parts.find((p) => p.type === 'accCavity')!.position)
          return Math.sign(d.cross(c).dot(main[0]))
        })
      expect(sides.length).toBeGreaterThanOrEqual(2)
      for (const side of sides) expect(side).toBe(sides[0])
    }
  })

  it('stands every main-ring dipole on a rail bed that carries it through its retract, touching it without biting in', () => {
    const standBox = boxOf('accStand')
    const dipoleBox = boxOf('accDipole')
    for (const seed of SEEDS) {
      for (const partCount of ROLE_BUDGETS) {
        const parts = generatePattern({ ...base, seed, partCount }).children
        const n = ringNormal(parts)!
        const stands = parts.filter((p) => p.type === 'accStand')
        const dipoles = parts.filter(isMainDipole)
        // The Outro spends the stands' budget on the detector; every other
        // role stands the whole ring. Never a ring half on stands.
        if (partCount >= 35) expect(stands).toHaveLength(dipoles.length)
        else expect([0, dipoles.length]).toContain(stands.length)
        if (stands.length === 0) continue
        for (const d of dipoles) {
          const home = vec(d.position)
          const s = stands.reduce((a, b) => (vec(a.position).distanceTo(home) < vec(b.position).distanceTo(home) ? a : b))
          expect(sameTurn(s.rotation, d.rotation)).toBe(true)
          const top = vec(s.position).dot(n) + standBox.max.y * s.scale[1]
          const underside = home.dot(n) + dipoleBox.min.y * d.scale[1]
          expect(top).toBeCloseTo(underside, 9)
          const inward = localAxis(d.rotation, Z)
          const across = (p: THREE.Vector3) => p.clone().sub(vec(s.position)).dot(inward)
          for (const at of [home, home.clone().addScaledVector(inward, RETRACT)]) {
            expect(across(at)).toBeGreaterThan(standBox.min.z * s.scale[2])
            expect(across(at)).toBeLessThan(standBox.max.z * s.scale[2])
          }
        }
      }
    }
  })

  it('keeps every quadrupole clear of the dipoles either side of it, at any partCount', () => {
    // Swept over the whole range: the tightest straights a quadrupole still
    // fits sit at budgets between the role budgets.
    const hits: string[] = []
    for (const seed of SEEDS) {
      for (let partCount = 4; partCount <= 120; partCount++) {
        const parts = generatePattern({ ...base, seed, partCount }).children
        const dipoles = parts.filter((p) => p.type === 'accDipole')
        for (const q of parts.filter((p) => p.type === 'accQuadHalf')) {
          const qHome = posesOf(q)[0]
          for (const d of dipoles) {
            if (vec(q.position).distanceTo(vec(d.position)) > 0.9) continue
            const dHome = posesOf(d)[0]
            const bites = verticesOf(q, qHome).some((c) => inside(d, dHome, c)) || verticesOf(d, dHome).some((c) => inside(q, qHome, c))
            if (bites) hits.push(`seed ${seed} partCount ${partCount} quad ${q.id} dipole ${d.id}`)
          }
        }
      }
    }
    expect(hits).toEqual([])
  })

  it('never stacks two parts of a kind in one place and attitude, at any partCount', () => {
    const stacked: string[] = []
    for (const seed of SEEDS) {
      for (let partCount = 4; partCount <= 120; partCount++) {
        const seen = new Set<string>()
        for (const p of generatePattern({ ...base, seed, partCount }).children) {
          const key = `${p.type} ${[...p.position, ...p.rotation].map((x) => x.toFixed(5)).join()}`
          if (seen.has(key)) stacked.push(`seed ${seed} partCount ${partCount}: ${key}`)
          seen.add(key)
        }
      }
    }
    expect(stacked).toEqual([])
  })

  it('reaches every piece of its vocabulary within the partCount range', () => {
    const seen = new Set<string>()
    for (let partCount = 4; partCount <= 120; partCount++) {
      for (const p of generatePattern({ ...base, seed: 3310, partCount }).children) seen.add(p.type)
    }
    for (const type of Object.keys(ACCELERATOR_GEOMETRIES)) expect(seen).toContain(type)
  })

  it('lights the ring as a spectrum: dipole bands climb around the ring from the detector', () => {
    for (const seed of SEEDS) {
      for (const partCount of [100, 120]) {
        const parts = generatePattern({ ...base, seed, partCount }).children
        const n = ringNormal(parts)!
        const d = vec(parts.find((p) => p.type === 'accTracker')!.position)
        const e1 = d.clone().sub(n.clone().multiplyScalar(d.dot(n))).normalize()
        const e2 = new THREE.Vector3().crossVectors(e1, n)
        const azimuth = (p: THREE.Vector3) => (Math.atan2(p.dot(e2), p.dot(e1)) + 2 * Math.PI) % (2 * Math.PI)
        const bands = parts
          .filter(isMainDipole)
          .sort((a, b) => azimuth(vec(a.position)) - azimuth(vec(b.position)))
          .map((p) => p.reactivity.band)
        for (let i = 1; i < bands.length; i++) expect(bands[i]).toBeGreaterThanOrEqual(bands[i - 1])
        expect(new Set(bands).size).toBeGreaterThanOrEqual(5)
      }
    }
  })

  it('seats each RF cavity on a beam-pipe straight', () => {
    each((parts) => {
      const pipes = parts.filter((p) => p.type === 'pipe')
      for (const c of parts.filter((p) => p.type === 'accCavity')) {
        const at = vec(c.position)
        const pipe = pipes.find((p) => offPipe(p, at) < 1e-6)
        expect(pipe).toBeDefined()
        expect(Math.abs(localAxis(c.rotation, Y).dot(localAxis(pipe!.rotation, Y)))).toBeGreaterThan(1 - 1e-9)
      }
    })
  })

  it('moves every posed part on every pose change and keeps every pose inside the frame', () => {
    each((parts) => {
      for (const p of parts) {
        const poses = posesOf(p)
        for (const pose of poses) expect(vec(pose.position).length()).toBeLessThan(4.2)
        for (let i = 0; i < poses.length; i++) {
          for (let j = i + 1; j < poses.length; j++) {
            const moved = vec(poses[i].position).distanceTo(vec(poses[j].position)) > 1e-4
            expect(moved || !sameTurn(poses[i].rotation, poses[j].rotation)).toBe(true)
          }
        }
      }
    })
  })
})

function height0(bunches: MachinePart[]): number {
  const axis = vec(bunches[0].spin!.axis)
  return vec(bunches[0].position).dot(axis)
}

/** Points spread through a part's real bounding box (n per axis, corners
 *  included), placed at the given pose. */
function samplesOf(p: MachinePart, pose: PartPose, n: number): THREE.Vector3[] {
  const geo = PART_GEOMETRIES[p.type as RenderedPartType]
  if (!geo.boundingBox) geo.computeBoundingBox()
  const { min, max } = geo.boundingBox!
  const m = new THREE.Matrix4().compose(vec(pose.position), quat(pose.rotation), vec(p.scale))
  const out: THREE.Vector3[] = []
  const at = (lo: number, hi: number, i: number) => lo + ((hi - lo) * i) / (n - 1)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      for (let k = 0; k < n; k++) out.push(new THREE.Vector3(at(min.x, max.x, i), at(min.y, max.y, j), at(min.z, max.z, k)).applyMatrix4(m))
    }
  }
  return out
}

/** Every vertex of a part's geometry, placed at the given pose. */
function verticesOf(p: MachinePart, pose: PartPose): THREE.Vector3[] {
  const pos = PART_GEOMETRIES[p.type as RenderedPartType].getAttribute('position')
  const m = new THREE.Matrix4().compose(vec(pose.position), quat(pose.rotation), vec(p.scale))
  return Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m))
}

/** The segment a part spans along one of its local axes. */
function axisOf(p: MachinePart, local: THREE.Vector3): THREE.Line3 {
  const i = local.x ? 0 : local.y ? 1 : 2
  const half = localAxis(p.rotation, local).multiplyScalar(p.scale[i] / 2)
  return new THREE.Line3(vec(p.position).sub(half), vec(p.position).add(half))
}

/** A geometry's own bounding box (unit space). */
function boxOf(type: string): THREE.Box3 {
  const geo = PART_GEOMETRIES[type as RenderedPartType]
  if (!geo.boundingBox) geo.computeBoundingBox()
  return geo.boundingBox!
}

/** Whether point c lies strictly inside a part's bounding box at a pose. */
function inside(p: MachinePart, pose: PartPose, c: THREE.Vector3): boolean {
  const m = new THREE.Matrix4().compose(vec(pose.position), quat(pose.rotation), vec(p.scale)).invert()
  const u = c.clone().applyMatrix4(m)
  const { min, max } = boxOf(p.type)
  const e = 1e-6
  return u.x > min.x + e && u.x < max.x - e && u.y > min.y + e && u.y < max.y - e && u.z > min.z + e && u.z < max.z - e
}

/** Points the detector hides from view: within its slabs along the beam and
 *  inside its barrel across it. Nothing hides when there is no detector. */
function detectorInterior(parts: MachinePart[]): (p: THREE.Vector3) => boolean {
  const tracker = parts.find((p) => p.type === 'accTracker')
  if (!tracker) return () => false
  const centre = vec(tracker.position)
  const beam = localAxis(tracker.rotation, Y)
  let reach = 0
  for (const p of parts.filter((q) => DETECTOR.has(q.type))) {
    reach = Math.max(reach, Math.abs(vec(p.position).sub(centre).dot(beam)) + p.scale[1] / 2)
  }
  return (p) => {
    const d = p.clone().sub(centre)
    const s = d.dot(beam)
    return Math.abs(s) < reach && d.sub(beam.clone().multiplyScalar(s)).length() < 0.3
  }
}


