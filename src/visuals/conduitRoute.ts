// Conduit routing: bundles of rigid pipes walked over a coarse 3D grid in
// axis-aligned legs that turn only by right angles. Pure three math (no
// rendering) so the routing contract is unit-tested; Conduits.tsx instances
// the result.
//
// A bundle is a flat rack of parallel pipes. Its side vector is carried
// through every turn, so a turn inside the rack's plane bends the pipes as
// concentric elbows (inner pipe tighter) and a turn out of it stacks equal
// elbows — the pipes stay parallel at one spacing all along the route.
// Runs claim the grid cells they pass through, so no two runs ever cross,
// and none enters the central core.
import * as THREE from 'three'
import { createRng } from '../lib/random'

export interface ConduitParams {
  runs: number
  /** Legs (straight runs between turns) per route. */
  length: number
  /** Pipes per bundle. */
  bundle: number
  /** Pipe radius (clamped so every elbow fits inside its grid cell). */
  bore: number
  /** Edge of the routing volume. */
  spread: number
  /** Chance of a valve on each eligible leg. */
  valves: number
}

export type PathSegment =
  | { kind: 'line'; from: THREE.Vector3; to: THREE.Vector3; dir: THREE.Vector3; length: number }
  /** Quarter arc: starts at center + radius·ex heading along ey, ends at
   *  center + radius·ey heading along -ex. */
  | { kind: 'arc'; center: THREE.Vector3; ex: THREE.Vector3; ey: THREE.Vector3; radius: number; length: number }

export interface PipePath {
  run: number
  segments: PathSegment[]
  length: number
}

/** A cylinder piece: local +Y along the pipe. */
export interface CylinderPlacement {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  length: number
  radius: number
}

/** A quarter torus (local arc from +X to +Y about the origin). */
export interface ElbowPlacement {
  center: THREE.Vector3
  quaternion: THREE.Quaternion
  /** Bend radius in bores: elbows of one ratio share a geometry. */
  ratio: number
}

export interface ValvePlacement {
  pipe: number
  segment: number
  position: THREE.Vector3
  /** Handwheel axis (unit, across the pipe). */
  axis: THREE.Vector3
}

export interface ConduitLayout {
  bore: number
  pipes: PipePath[]
  straights: CylinderPlacement[]
  elbows: ElbowPlacement[]
  /** Flanges at every joint and blind caps at the open ends. */
  flanges: CylinderPlacement[]
  valves: ValvePlacement[]
}

const GRID = 8
/** Cells per side of the empty core (centred). Half the volume across, so
 *  the object at the layer origin keeps the middle of the frame: with a
 *  2-cell core the pipes crossed in front of it from every orbit angle. */
const CORE = 4
/** Pipe centre spacing inside a bundle, in bores. */
export const BUNDLE_GAP = 2.8
/** Innermost elbow bend radius, in bores (above 1: the tube must not fold). */
const INNER_BEND = 1.6
/** Flange radius in bores: two neighbours at BUNDLE_GAP never touch. */
export const FLANGE_RADIUS = 1.3
const FLANGE_THICKNESS = 0.55
/** Valve body around the pipe, in bores. BUNDLE_GAP leaves 0.1 bore between
 *  a body and its neighbouring pipe. */
export const VALVE_BODY_RADIUS = 1.7
export const VALVE_BODY_LENGTH = 2.6
/** Along-leg shift of each edge valve, in bores, opposite ways for the two
 *  edges: at one station the bodies of a two-pipe rack (2 × 1.7 across a
 *  2.8 gap) overlapped. Every pipe of a rack leaves and enters a leg at the
 *  same along-leg station, so opposite shifts always separate them. */
const VALVE_STAGGER = VALVE_BODY_LENGTH / 2 + 0.25
/** Shortest leg that seats a staggered body clear of both end flanges. */
const VALVE_LEG = 2 * (VALVE_STAGGER + VALVE_BODY_LENGTH / 2 + FLANGE_THICKNESS)
/** Share of a cell the widest elbow pair may take. */
const CELL_FILL = 0.8
const MAX_STEPS = 3

const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)] as const
const Y = AXES[1]

function axisOf(v: THREE.Vector3): number {
  return Math.abs(v.x) > 0.5 ? 0 : Math.abs(v.y) > 0.5 ? 1 : 2
}

function basis(x: THREE.Vector3, y: THREE.Vector3): THREE.Quaternion {
  const z = new THREE.Vector3().crossVectors(x, y)
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
}

function along(dir: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(Y, dir)
}

interface Route {
  /** Grid points (cell centres, world units), one per turn plus both ends. */
  points: THREE.Vector3[]
  dirs: THREE.Vector3[]
}

/** Orthogonal walks that claim their cells; a run that cannot leave its
 *  start cell is dropped. */
function routeRuns(seed: number, params: ConduitParams): Route[] {
  const rng = createRng((seed ^ 0x51ed270b) >>> 0)
  const cell = params.spread / GRID
  const key = (c: number[]) => (c[0] * GRID + c[1]) * GRID + c[2]
  // The central cells stay empty: the layer usually sits on the object, and
  // pipes threaded through it read as a clipping fault, not as plant.
  const core = Array.from({ length: CORE }, (_, i) => (GRID - CORE) / 2 + i)
  const taken = new Set<number>(core.flatMap((x) => core.flatMap((y) => core.map((z) => key([x, y, z])))))
  const inside = (c: number[]) => c.every((x) => x >= 0 && x < GRID)
  const world = (c: number[]) => new THREE.Vector3(...c.map((x) => (x - (GRID - 1) / 2) * cell))
  const routes: Route[] = []
  for (let run = 0; run < params.runs; run++) {
    let start: number[] | null = null
    for (let attempt = 0; attempt < 40 && !start; attempt++) {
      const c = [0, 1, 2].map(() => Math.floor(rng() * GRID))
      if (!taken.has(key(c))) start = c
    }
    if (!start) break
    let at = start
    const claimed = [key(at)]
    const points = [world(at)]
    const dirs: THREE.Vector3[] = []
    let prev = -1
    for (let leg = 0; leg < params.length; leg++) {
      const options: { axis: number; sign: number; steps: number }[] = []
      for (let axis = 0; axis < 3; axis++) {
        if (axis === prev) continue
        for (const sign of [1, -1]) for (let steps = 1; steps <= MAX_STEPS; steps++) options.push({ axis, sign, steps })
      }
      // Shuffle, then take the first option whose cells are all free.
      for (let i = options.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1))
        ;[options[i], options[j]] = [options[j], options[i]]
      }
      const free = (o: { axis: number; sign: number; steps: number }) => {
        for (let s = 1; s <= o.steps; s++) {
          const c = [...at]
          c[o.axis] += o.sign * s
          if (!inside(c) || taken.has(key(c)) || claimed.includes(key(c))) return false
        }
        return true
      }
      const pick = options.find(free)
      if (!pick) break
      for (let s = 1; s <= pick.steps; s++) {
        const c = [...at]
        c[pick.axis] += pick.sign * s
        claimed.push(key(c))
        if (s === pick.steps) at = c
      }
      points.push(world(at))
      dirs.push(AXES[pick.axis].clone().multiplyScalar(pick.sign))
      prev = pick.axis
    }
    if (dirs.length === 0) continue
    for (const k of claimed) taken.add(k)
    routes.push({ points, dirs })
  }
  return routes
}

export function layoutConduits(seed: number, params: ConduitParams): ConduitLayout {
  const bundle = Math.max(1, Math.round(params.bundle))
  const cell = params.spread / GRID
  const halfRack = ((bundle - 1) / 2) * BUNDLE_GAP
  // The outermost elbow pair (2 × widest radius) plus a flange each must fit in a cell.
  const bore = Math.min(params.bore, (cell * CELL_FILL) / (2 * (2 * halfRack + INNER_BEND) + 2 * FLANGE_THICKNESS))
  const bend0 = (halfRack + INNER_BEND) * bore
  const rng = createRng((seed ^ 0x2c1b3c6d) >>> 0)

  const layout: ConduitLayout = { bore, pipes: [], straights: [], elbows: [], flanges: [], valves: [] }
  const routes = routeRuns(seed, params)
  routes.forEach((route, run) => {
    const { points, dirs } = route
    // Rack side per leg, carried through each turn (a 90° turn about
    // n = d_in × d_out maps the incoming direction onto the outgoing one and
    // the outgoing one onto minus the incoming).
    const sides: THREE.Vector3[] = []
    const others = [0, 1, 2].filter((a) => a !== axisOf(dirs[0]))
    sides.push(AXES[others[Math.floor(rng() * 2)]].clone())
    for (let l = 1; l < dirs.length; l++) {
      const prev = sides[l - 1]
      const dot = prev.dot(dirs[l])
      sides.push(Math.abs(dot) > 0.5 ? dirs[l - 1].clone().multiplyScalar(-dot) : prev.clone())
    }
    const valveLegs = new Set<number>()
    for (let l = 0; l < dirs.length; l++) if (rng() < params.valves) valveLegs.add(l)

    for (let j = 0; j < bundle; j++) {
      const offset = (j - (bundle - 1) / 2) * BUNDLE_GAP * bore
      const segments: PathSegment[] = []
      let cursor = points[0].clone().addScaledVector(sides[0], offset)
      const pipeIndex = layout.pipes.length
      const addLine = (to: THREE.Vector3, dir: THREE.Vector3, leg: number) => {
        const length = cursor.distanceTo(to)
        segments.push({ kind: 'line', from: cursor.clone(), to: to.clone(), dir: dir.clone(), length })
        layout.straights.push({ position: cursor.clone().lerp(to, 0.5), quaternion: along(dir), length, radius: bore })
        for (const [end, sign] of [[cursor, 1], [to, -1]] as const) {
          layout.flanges.push({
            position: end.clone().addScaledVector(dir, sign * FLANGE_THICKNESS * bore * 0.5),
            quaternion: along(dir),
            length: FLANGE_THICKNESS * bore,
            radius: FLANGE_RADIUS * bore,
          })
        }
        // Valves ride the bundle's edge pipes, wheels facing out of the rack.
        const edge = bundle === 1 || j === 0 || j === bundle - 1
        if (valveLegs.has(leg) && edge && length > VALVE_LEG * bore) {
          const sign = j === 0 ? -1 : 1
          const position = cursor.clone().lerp(to, 0.5)
          const outward = sides[leg].clone().multiplyScalar(bundle === 1 ? 1 : sign)
          // A lone pipe has no rack to face out of: its wheel turns away from the core.
          if (bundle === 1 && outward.dot(position) < 0) outward.negate()
          if (bundle > 1) position.addScaledVector(dir, sign * VALVE_STAGGER * bore)
          layout.valves.push({ pipe: pipeIndex, segment: segments.length - 1, position, axis: outward })
        }
        cursor = to.clone()
      }
      for (let l = 1; l < dirs.length; l++) {
        const dIn = dirs[l - 1]
        const dOut = dirs[l]
        const sIn = sides[l - 1]
        const sOut = sides[l]
        const corner = points[l].clone()
          .addScaledVector(sIn, offset)
          .addScaledVector(sOut, offset)
          .addScaledVector(sIn, -offset * sIn.dot(sOut))
        const radius = bend0 - offset * sIn.dot(dOut)
        addLine(corner.clone().addScaledVector(dIn, -radius), dIn, l - 1)
        const center = corner.clone().addScaledVector(dIn, -radius).addScaledVector(dOut, radius)
        const ex = dOut.clone().negate()
        const ey = dIn.clone()
        segments.push({ kind: 'arc', center, ex, ey, radius, length: (Math.PI / 2) * radius })
        layout.elbows.push({ center, quaternion: basis(ex, ey), ratio: Math.round((radius / bore) * 1000) / 1000 })
        cursor = corner.clone().addScaledVector(dOut, radius)
      }
      const last = dirs.length - 1
      addLine(points[last + 1].clone().addScaledVector(sides[last], offset), dirs[last], last)
      layout.pipes.push({ run, segments, length: segments.reduce((a, s) => a + s.length, 0) })
    }
  })
  return layout
}

/** How far arc length s can move either way and stay on one straight: the
 *  distance to the nearer end of its line segment, 0 on an elbow. */
export function straightReach(path: PipePath, s: number): number {
  let rest = Math.min(path.length, Math.max(0, s))
  for (let i = 0; i < path.segments.length; i++) {
    const seg = path.segments[i]
    if (rest > seg.length && i < path.segments.length - 1) {
      rest -= seg.length
      continue
    }
    return seg.kind === 'line' ? Math.max(0, Math.min(rest, seg.length - rest)) : 0
  }
  return 0
}

/** Point and unit tangent at arc length s along a pipe (clamped to its ends). */
export function pointOnPath(path: PipePath, s: number, outPoint: THREE.Vector3, outTangent: THREE.Vector3): void {
  let rest = Math.min(path.length, Math.max(0, s))
  for (let i = 0; i < path.segments.length; i++) {
    const seg = path.segments[i]
    if (rest > seg.length && i < path.segments.length - 1) {
      rest -= seg.length
      continue
    }
    const u = seg.length > 0 ? Math.min(1, rest / seg.length) : 0
    if (seg.kind === 'line') {
      outPoint.copy(seg.from).lerp(seg.to, u)
      outTangent.copy(seg.dir)
    } else {
      const a = u * (Math.PI / 2)
      outPoint.copy(seg.center).addScaledVector(seg.ex, seg.radius * Math.cos(a)).addScaledVector(seg.ey, seg.radius * Math.sin(a))
      outTangent.copy(seg.ex).multiplyScalar(-Math.sin(a)).addScaledVector(seg.ey, Math.cos(a))
    }
    return
  }
}
