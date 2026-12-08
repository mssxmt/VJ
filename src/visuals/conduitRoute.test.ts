import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  BUNDLE_GAP, VALVE_BODY_LENGTH, VALVE_BODY_RADIUS, layoutConduits, pointOnPath, straightReach,
  type ConduitLayout, type ConduitParams,
} from './conduitRoute'

const base: ConduitParams = { runs: 6, length: 6, bundle: 3, bore: 0.08, spread: 10, valves: 0.5 }
const SEEDS = [1, 42, 777, 2244, 5150, 9998]
/** Every bundle width at the extremes of bore and spread. */
const VARIANTS: ConduitParams[] = [1, 2, 3, 4].flatMap((bundle) =>
  [{ spread: 4, bore: 0.16 }, { spread: 16, bore: 0.02 }, { spread: 10, bore: 0.08 }].map((v) => ({ ...base, ...v, bundle, valves: 1 })),
)

function distanceToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = b.clone().sub(a)
  const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / ab.lengthSq()))
  return p.distanceTo(a.clone().addScaledVector(ab, t))
}

function samples(layout: ConduitLayout, step: number): { pipe: number; p: THREE.Vector3 }[] {
  const out: { pipe: number; p: THREE.Vector3 }[] = []
  const p = new THREE.Vector3()
  const t = new THREE.Vector3()
  layout.pipes.forEach((pipe, i) => {
    for (let s = 0; s <= pipe.length; s += step) {
      pointOnPath(pipe, s, p, t)
      out.push({ pipe: i, p: p.clone() })
    }
  })
  return out
}

describe('conduit routing', () => {
  it('is deterministic per seed and changes with it', () => {
    expect(layoutConduits(7, base)).toEqual(layoutConduits(7, base))
    expect(layoutConduits(7, base)).not.toEqual(layoutConduits(8, base))
  })

  it('runs every straight leg along a grid axis and turns only by right angles', () => {
    for (const seed of SEEDS) {
      for (const pipe of layoutConduits(seed, base).pipes) {
        const lines = pipe.segments.filter((s) => s.kind === 'line')
        for (const line of lines) {
          const axes = line.dir.toArray().filter((x) => Math.abs(x) > 1e-9)
          expect(axes).toHaveLength(1)
        }
        for (let i = 1; i < pipe.segments.length - 1; i++) {
          const arc = pipe.segments[i]
          if (arc.kind !== 'arc') continue
          const before = pipe.segments[i - 1]
          const after = pipe.segments[i + 1]
          expect(before.kind).toBe('line')
          expect(after.kind).toBe('line')
          if (before.kind !== 'line' || after.kind !== 'line') continue
          expect(Math.abs(before.dir.dot(after.dir))).toBeLessThan(1e-9)
          // The elbow meets both legs exactly (no gap, no kink).
          const start = new THREE.Vector3()
          const end = new THREE.Vector3()
          const tangent = new THREE.Vector3()
          pointOnPath({ ...pipe, segments: [arc], length: arc.length }, 0, start, tangent)
          expect(start.distanceTo(before.to)).toBeLessThan(1e-6)
          expect(tangent.dot(before.dir)).toBeCloseTo(1, 6)
          pointOnPath({ ...pipe, segments: [arc], length: arc.length }, arc.length, end, tangent)
          expect(end.distanceTo(after.from)).toBeLessThan(1e-6)
          expect(tangent.dot(after.dir)).toBeCloseTo(1, 6)
        }
      }
    }
  })

  it('keeps the pipes of a bundle parallel, turning together', () => {
    for (const seed of SEEDS) {
      const layout = layoutConduits(seed, base)
      const byRun = new Map<number, typeof layout.pipes>()
      for (const pipe of layout.pipes) byRun.set(pipe.run, [...(byRun.get(pipe.run) ?? []), pipe])
      for (const pipes of byRun.values()) {
        const shape = (p: (typeof pipes)[number]) =>
          p.segments.filter((s) => s.kind === 'line').map((s) => (s.kind === 'line' ? s.dir.toArray().join() : ''))
        for (const pipe of pipes) expect(shape(pipe)).toEqual(shape(pipes[0]))
        // One bend axis per corner: a turn in the rack's plane bends the pipes
        // as concentric elbows; a turn out of it stacks them along the axis.
        const arcs = (p: (typeof pipes)[number]) => p.segments.filter((s) => s.kind === 'arc')
        for (const pipe of pipes) {
          arcs(pipe).forEach((arc, i) => {
            const ref = arcs(pipes[0])[i]
            if (arc.kind !== 'arc' || ref.kind !== 'arc') return
            const axis = new THREE.Vector3().crossVectors(ref.ex, ref.ey)
            expect(arc.center.clone().sub(ref.center).cross(axis).length()).toBeLessThan(1e-9)
          })
        }
      }
    }
  })

  it('never lets two pipes touch, inside a bundle or across runs', () => {
    for (const seed of SEEDS) {
      const layout = layoutConduits(seed, base)
      const points = samples(layout, 0.05)
      let closest = Infinity
      for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
          if (points[i].pipe === points[j].pipe) continue
          closest = Math.min(closest, points[i].p.distanceTo(points[j].p))
        }
      }
      // Two pipe radii plus a visible gap (sampling error is under step/2).
      expect(closest).toBeGreaterThan(2 * layout.bore + 0.02)
    }
  })

  it('leaves the middle half of the volume empty, so the pipes frame whatever sits at the layer origin', () => {
    for (const seed of SEEDS) {
      const layout = layoutConduits(seed, base)
      for (const { p } of samples(layout, 0.1)) {
        expect(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))).toBeGreaterThan(base.spread / 4 + layout.bore)
      }
    }
  })

  it('stays inside the routing volume', () => {
    for (const seed of SEEDS) {
      const layout = layoutConduits(seed, base)
      for (const { p } of samples(layout, 0.1)) {
        expect(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))).toBeLessThanOrEqual(base.spread / 2 + 1e-6)
      }
    }
  })

  it('routes at least the requested runs when the volume has room, and more valves for a higher valve setting', () => {
    const few = layoutConduits(3, { ...base, valves: 0.1 })
    const many = layoutConduits(3, { ...base, valves: 1 })
    expect(new Set(few.pipes.map((p) => p.run)).size).toBe(base.runs)
    expect(many.valves.length).toBeGreaterThan(few.valves.length)
  })

  it('seats every valve body on a straight leg clear of its flanges, its wheel axis across the pipe', () => {
    for (const params of VARIANTS) {
      for (const seed of SEEDS) {
        const layout = layoutConduits(seed, params)
        const half = (VALVE_BODY_LENGTH / 2) * layout.bore
        for (const valve of layout.valves) {
          const pipe = layout.pipes[valve.pipe]
          const line = pipe.segments[valve.segment]
          expect(line.kind).toBe('line')
          if (line.kind !== 'line') continue
          const along = valve.position.clone().sub(line.from)
          expect(along.clone().cross(line.dir).length()).toBeLessThan(1e-6)
          // Flanges take the last FLANGE_THICKNESS (0.55) bores of each end.
          expect(along.dot(line.dir) - half).toBeGreaterThan(0.55 * layout.bore)
          expect(along.dot(line.dir) + half).toBeLessThan(line.length - 0.55 * layout.bore)
          expect(Math.abs(valve.axis.dot(line.dir))).toBeLessThan(1e-9)
        }
      }
    }
  })

  it('never lets a valve body touch another pipe or another valve body, at any bundle width', () => {
    for (const params of VARIANTS) {
      for (const seed of SEEDS) {
        const layout = layoutConduits(seed, params)
        const r = VALVE_BODY_RADIUS * layout.bore
        const axisOf = (v: (typeof layout.valves)[number]) => {
          const line = layout.pipes[v.pipe].segments[v.segment]
          const dir = line.kind === 'line' ? line.dir : new THREE.Vector3()
          const half = (VALVE_BODY_LENGTH / 2) * layout.bore
          return { dir, a: v.position.clone().addScaledVector(dir, -half), b: v.position.clone().addScaledVector(dir, half) }
        }
        // Only the rack's own pipes pass within reach: runs claim separate
        // cells, and the pipes of a rack share one segment layout, so the
        // valve's leg and the elbows either side of it cover every neighbour.
        const p = new THREE.Vector3()
        const t = new THREE.Vector3()
        let nearest = Infinity
        for (const valve of layout.valves) {
          const { a, b } = axisOf(valve)
          const own = layout.pipes[valve.pipe]
          layout.pipes.forEach((pipe, index) => {
            if (index === valve.pipe || pipe.run !== own.run) return
            const before = pipe.segments.slice(0, Math.max(0, valve.segment - 1)).reduce((sum, seg) => sum + seg.length, 0)
            const span = pipe.segments.slice(Math.max(0, valve.segment - 1), valve.segment + 2).reduce((sum, seg) => sum + seg.length, 0)
            for (let s = before; s <= before + span; s += layout.bore / 2) {
              pointOnPath(pipe, s, p, t)
              nearest = Math.min(nearest, distanceToSegment(p, a, b))
            }
          })
        }
        expect(nearest).toBeGreaterThan(r + layout.bore)
        // Parallel bodies only overlap where their spans along the leg overlap.
        let overlaps = 0
        layout.valves.forEach((v, i) => layout.valves.slice(i + 1).forEach((w) => {
          const A = axisOf(v)
          if (Math.abs(A.dir.dot(axisOf(w).dir)) < 0.99) return
          const offset = w.position.clone().sub(v.position)
          const gapAlong = Math.abs(offset.dot(A.dir)) - VALVE_BODY_LENGTH * layout.bore
          const across = offset.clone().addScaledVector(A.dir, -offset.dot(A.dir)).length()
          if (gapAlong <= 0 && across <= 2 * r) overlaps++
        }))
        expect(overlaps).toBe(0)
      }
    }
  })

  it('keeps the rack spacing wide enough for a valve body beside a neighbouring pipe', () => {
    expect(BUNDLE_GAP).toBeGreaterThan(VALVE_BODY_RADIUS + 1)
  })

  it('reports how far a point can reach along its straight without entering an elbow or leaving the pipe', () => {
    for (const params of VARIANTS) {
      const layout = layoutConduits(5150, params)
      const p = new THREE.Vector3()
      const t = new THREE.Vector3()
      const t2 = new THREE.Vector3()
      for (const pipe of layout.pipes) {
        for (let s = 0; s <= pipe.length; s += pipe.length / 97) {
          const reach = straightReach(pipe, s)
          expect(reach).toBeGreaterThanOrEqual(0)
          pointOnPath(pipe, s, p, t)
          for (const end of [Math.max(0, s - reach), Math.min(pipe.length, s + reach)]) {
            pointOnPath(pipe, end, p, t2)
            expect(t2.dot(t)).toBeCloseTo(1, 9)
          }
          expect(s - reach).toBeGreaterThanOrEqual(-1e-9)
          expect(s + reach).toBeLessThanOrEqual(pipe.length + 1e-9)
        }
        // Mid-leg the reach is half the straight, not a degenerate 0.
        const first = pipe.segments[0]
        expect(straightReach(pipe, first.length / 2)).toBeCloseTo(first.length / 2, 9)
      }
    }
  })
})
