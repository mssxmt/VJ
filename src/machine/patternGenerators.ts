// Construction grammars for the patterns beyond machine. Each returns
// the same MachinePart tree shape as generateMachine — an invisible 'anchor'
// root with every part as a direct child — so flatten, scatter, convulsions
// and HUD tracking stay shared. A grammar owns what the legacy generators
// leave to defaults:
//   - its silhouette and part vocabulary,
//   - its convulsion poses: every alternate is a LEGAL configuration of that
//     structure (lattice parts rotate onto the lattice, voxels slide whole
//     cells, stack slices shift and turn), so a spasm reads as precise
//     reconfiguration instead of noise,
//   - its scatter directions (escape) and its band layout, which maps the
//     spectrum onto the structure (stack: bass at the base, air at the top).
// Per-structure randomness (tilts, lean, rare off-grid parts) keeps the
// "alien" half of the design brief; the grammar supplies the "precise" half.
import * as THREE from 'three'
import { createRng, hashString, pick, range } from '../lib/random'
import { BAND_COUNT } from '../audio/bands'
import {
  generateMachine,
  type MachineConfig,
  type MachinePart,
  type PartType,
} from './generate'

type Vec3 = [number, number, number]

interface Placement {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
}

interface PartSpec extends Placement {
  scale: Vec3
  band: number
  /** Convulsion alternates (the primary placement is prepended). */
  alternates?: Placement[]
  escape?: THREE.Vector3
  anchored?: boolean
  spin?: { axis: THREE.Vector3; rate: number; group: number }
  cohort?: number
  poseLink?: number
}

const Y = new THREE.Vector3(0, 1, 0)
const AXES = [new THREE.Vector3(1, 0, 0), Y, new THREE.Vector3(0, 0, 1)] as const
const _euler = new THREE.Euler()

/** The 9 non-identity quarter-turn rotations about the principal axes. Applied
 *  to a part on a cubic grid they land it on the same grid. */
const CUBE_TURNS: readonly THREE.Quaternion[] = AXES.flatMap((axis) =>
  [1, 2, 3].map((k) => new THREE.Quaternion().setFromAxisAngle(axis, (k * Math.PI) / 2)),
)

function clampBand(b: number): number {
  return Math.min(BAND_COUNT - 1, Math.max(0, Math.floor(b)))
}

function eulerOf(q: THREE.Quaternion): Vec3 {
  _euler.setFromQuaternion(q, 'XYZ')
  return [_euler.x, _euler.y, _euler.z]
}

function randomUnit(rng: () => number): THREE.Vector3 {
  // Uniform on the sphere (Archimedes): z uniform, azimuth uniform.
  const z = rng() * 2 - 1
  const a = rng() * Math.PI * 2
  const r = Math.sqrt(1 - z * z)
  return new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a))
}

function aimY(dir: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(Y, dir.clone().normalize())
}

/** n distinct picks (or fewer when the pool is smaller). */
function pickDistinct<T>(rng: () => number, pool: readonly T[], n: number): T[] {
  const copy = pool.slice()
  const out: T[] = []
  while (out.length < n && copy.length > 0) out.push(copy.splice(Math.floor(rng() * copy.length), 1)[0])
  return out
}

/** Rigidly rotate a placement about the object origin. */
function turned(p: Placement, r: THREE.Quaternion): Placement {
  return {
    position: p.position.clone().applyQuaternion(r),
    quaternion: r.clone().multiply(p.quaternion),
  }
}

class Grammar {
  readonly rng: () => number
  readonly root: MachinePart
  /** Whole-structure orientation applied to every part on add (tilts). */
  readonly frame = new THREE.Quaternion()
  private readonly total: number
  private nextId = 1

  constructor(config: MachineConfig) {
    this.rng = createRng(hashString(`${config.pattern}:${Math.floor(config.seed)}`))
    this.total = Math.max(2, Math.round(config.partCount))
    this.root = {
      id: 0,
      type: 'anchor',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      reactivity: { band: 0, punch: 0, spin: 0, flash: 0 },
      children: [],
      anchored: true,
    }
  }

  /** Parts that may still be added before countParts(root) hits the budget. */
  remaining(): number {
    return this.total - 1 - this.root.children.length
  }

  full(): boolean {
    return this.remaining() <= 0
  }

  add(type: PartType, spec: PartSpec): MachinePart {
    const rng = this.rng
    const place = (p: Placement) => ({
      position: p.position.clone().applyQuaternion(this.frame).toArray() as Vec3,
      rotation: eulerOf(this.frame.clone().multiply(p.quaternion)),
    })
    const primary = place(spec)
    const part: MachinePart = {
      id: this.nextId++,
      type,
      position: primary.position,
      rotation: primary.rotation,
      scale: spec.scale,
      reactivity: {
        band: clampBand(spec.band),
        punch: range(rng, 0.25, 0.9),
        spin: range(rng, -1, 1),
        flash: range(rng, 0.2, 1),
      },
      children: [],
    }
    if (spec.alternates && spec.alternates.length > 0) {
      part.poses = [
        { position: [...primary.position] as Vec3, rotation: [...primary.rotation] as Vec3 },
        ...spec.alternates.map(place),
      ]
    }
    if (spec.escape && spec.escape.lengthSq() > 1e-8) {
      part.escape = spec.escape.clone().applyQuaternion(this.frame).normalize().toArray() as Vec3
    }
    if (spec.anchored) part.anchored = true
    if (spec.cohort !== undefined) part.cohort = spec.cohort
    if (spec.poseLink !== undefined) part.poseLink = spec.poseLink
    if (spec.spin) {
      part.spin = {
        axis: spec.spin.axis.clone().applyQuaternion(this.frame).normalize().toArray() as Vec3,
        rate: spec.spin.rate,
        group: spec.spin.group,
      }
    }
    this.root.children.push(part)
    return part
  }
}

// --- lattice: a space frame grown site by site ------------------------------
// Small joints on a cubic grid joined by rods, grown as a random walk so the
// frame branches (complexity) or packs (low complexity), with rare diagonal
// braces and panels. Convulsions slide parts by whole cells along the grid:
// every alternate is still a lattice site/edge, so the frame re-wires itself
// in place. (Quarter-turning parts about the origin was tried first: the
// rotated sites are mostly empty, so the frame dissolved into a pile.)

const LATTICE_DIRS: readonly Vec3[] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
]
const LATTICE_DIAGONALS: readonly Vec3[] = [
  [1, 1, 0], [1, -1, 0], [-1, 1, 0], [-1, -1, 0],
  [1, 0, 1], [1, 0, -1], [-1, 0, 1], [-1, 0, -1],
  [0, 1, 1], [0, 1, -1], [0, -1, 1], [0, -1, -1],
]

export function generateLattice(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  const s = range(rng, 0.6, 0.82)
  const maxCell = 2 + Math.round(config.complexity * 2)
  const rodT = range(rng, 0.04, 0.065)
  const nodeR = range(rng, 0.07, 0.11)
  // Per-axis growth bias: some lattices become slabs, some towers.
  const bias = [range(rng, 0.25, 1), range(rng, 0.25, 1), range(rng, 0.25, 1)]
  const dirWeights = LATTICE_DIRS.map((d) => bias[d[0] !== 0 ? 0 : d[1] !== 0 ? 1 : 2])
  const weightSum = dirWeights.reduce((a, b) => a + b, 0)
  g.frame.setFromEuler(new THREE.Euler(range(rng, -0.5, 0.5), rng() * Math.PI * 2, range(rng, -0.35, 0.35)))

  const key = (c: Vec3) => `${c[0]},${c[1]},${c[2]}`
  const sites = new Map<string, Vec3>()
  const order: Vec3[] = []
  const edges = new Set<string>()
  const maxR = maxCell * s * Math.SQRT2
  const bandAt = (p: THREE.Vector3) => (p.length() / maxR) * BAND_COUNT
  const slides = (base: Placement, axes: readonly Vec3[]) =>
    pickDistinct(rng, axes, 3).map((d) => ({
      position: base.position.clone().add(new THREE.Vector3(d[0] * s, d[1] * s, d[2] * s)),
      quaternion: base.quaternion.clone(),
    }))
  // The frame splits into octant blocks that drift apart rigidly.
  const octant = (p: THREE.Vector3) => ({
    cohort: (p.x >= 0 ? 1 : 0) + (p.y >= 0 ? 2 : 0) + (p.z >= 0 ? 4 : 0),
    escape: new THREE.Vector3(p.x >= 0 ? 1 : -1, p.y >= 0 ? 1 : -1, p.z >= 0 ? 1 : -1),
  })

  const addNode = (c: Vec3, hub = false) => {
    sites.set(key(c), c)
    order.push(c)
    const base: Placement = {
      position: new THREE.Vector3(c[0] * s, c[1] * s, c[2] * s),
      quaternion: new THREE.Quaternion(),
    }
    const r = nodeR * (hub ? 2.2 : rng() < 0.15 ? 1.5 : 1)
    g.add('node', {
      ...base,
      scale: [r, r, r],
      band: bandAt(base.position),
      alternates: hub ? undefined : slides(base, LATTICE_DIRS),
      ...octant(base.position),
      anchored: hub,
    })
  }
  const addRod = (a: Vec3, b: Vec3) => {
    const pa = new THREE.Vector3(a[0] * s, a[1] * s, a[2] * s)
    const pb = new THREE.Vector3(b[0] * s, b[1] * s, b[2] * s)
    const dir = pb.clone().sub(pa)
    const base: Placement = { position: pa.clone().add(pb).multiplyScalar(0.5), quaternion: aimY(dir) }
    // Along its own line (stays on the edge), or sideways onto a parallel edge.
    const along: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const back: Vec3 = [-along[0], -along[1], -along[2]]
    const sideways = LATTICE_DIRS.filter((d) => d[0] * along[0] + d[1] * along[1] + d[2] * along[2] === 0)
    g.add('rod', {
      ...base,
      scale: [rodT, dir.length() * 0.94, rodT],
      band: bandAt(base.position),
      alternates: [
        ...slides(base, [along, back]).slice(0, 2),
        ...slides(base, sideways).slice(0, 1),
      ],
      ...octant(base.position),
    })
  }
  const addPanel = (from: Vec3, d: Vec3) => {
    // A filled cell face: the axis d plus one perpendicular axis span it.
    const axis = d[0] !== 0 ? 0 : d[1] !== 0 ? 1 : 2
    const across = (axis + 1 + Math.floor(rng() * 2)) % 3
    const normalAxis = 3 - axis - across
    const sign = rng() < 0.5 ? -1 : 1
    const center = new THREE.Vector3(from[0], from[1], from[2])
    center.setComponent(axis, center.getComponent(axis) + d[axis] * 0.5)
    center.setComponent(across, center.getComponent(across) + sign * 0.5)
    center.multiplyScalar(s)
    const base: Placement = { position: center, quaternion: aimY(AXES[normalAxis].clone()) }
    const inPlane = LATTICE_DIRS.filter((dd) => dd[normalAxis] === 0)
    g.add('plate', {
      ...base,
      scale: [s * 0.86, 1, s * 0.86],
      band: bandAt(center),
      alternates: slides(base, inPlane),
      ...octant(center),
    })
  }

  addNode([0, 0, 0], true)
  let guard = 0
  while (!g.full() && guard++ < 6000) {
    const from =
      rng() < config.complexity
        ? order[order.length - 1 - Math.floor(rng() * Math.min(4, order.length))]
        : pick(rng, order)
    // Close cells first when a neighbour already exists: a frame reads as a
    // frame through its closed loops, a pure walk reads as loose sticks.
    if (rng() < 0.45) {
      const open = LATTICE_DIRS.map((dd): Vec3 => [from[0] + dd[0], from[1] + dd[1], from[2] + dd[2]]).filter(
        (to) => sites.has(key(to)) && !edges.has([key(from), key(to)].sort().join('|')),
      )
      if (open.length > 0) {
        const to = pick(rng, open)
        edges.add([key(from), key(to)].sort().join('|'))
        addRod(from, to)
        continue
      }
    }
    let d: Vec3
    if (rng() < 0.1) d = pick(rng, LATTICE_DIAGONALS)
    else {
      let w = rng() * weightSum
      let i = 0
      while (i < LATTICE_DIRS.length - 1 && (w -= dirWeights[i]) > 0) i++
      d = LATTICE_DIRS[i]
    }
    const to: Vec3 = [from[0] + d[0], from[1] + d[1], from[2] + d[2]]
    if (Math.max(Math.abs(to[0]), Math.abs(to[1]), Math.abs(to[2])) > maxCell) continue
    const edge = [key(from), key(to)].sort().join('|')
    if (edges.has(edge)) continue
    if (!sites.has(key(to))) addNode(to)
    if (g.full()) break
    edges.add(edge)
    addRod(from, to)
    const axial = Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) === 1
    if (axial && !g.full() && rng() < 0.07) addPanel(from, d)
  }
  // Degenerate budgets (tiny lattices that ran out of free edges) still get
  // exactly partCount parts: stray nodes just outside the frame.
  while (!g.full()) {
    const c = pick(rng, order)
    addNode([c[0] + pick(rng, [-1, 1]), c[1], c[2] + pick(rng, [-1, 1])])
  }
  return g.root
}

// --- shard: a crystal burst --------------------------------------------------
// Elongated crystals grow out of a dominant core crystal in 2-4 clustered
// directions with power-law lengths (few long, many short); a few thin glass
// fragments float on the outer shell. Convulsions retract crystals into the
// core, overshoot them outward, or swing them a quarter turn: a spiked pulse.

export function generateShard(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  const clusters = Array.from({ length: 2 + Math.floor(rng() * 3) }, () => randomUnit(rng))
  const spread = 0.35 + config.complexity * 0.7
  const coreQ = aimY(randomUnit(rng).add(new THREE.Vector3(0, 2.5, 0)))
  const coreK = range(rng, 0.9, 1.2)
  g.add('crystal', {
    position: new THREE.Vector3(),
    quaternion: coreQ,
    scale: [0.85 * coreK, 2.5 * coreK, 0.85 * coreK],
    band: 0,
    anchored: true,
  })
  while (!g.full()) {
    if (rng() < 0.12) {
      // Floating fragment: a thin plate shard on the outer shell.
      const d = randomUnit(rng)
      const base: Placement = {
        position: d.clone().multiplyScalar(range(rng, 2.3, 3.4)),
        quaternion: new THREE.Quaternion().setFromEuler(
          new THREE.Euler(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI),
        ),
      }
      g.add('plate', {
        ...base,
        scale: [range(rng, 0.16, 0.42), range(rng, 0.7, 1.4), range(rng, 0.25, 0.6)],
        band: BAND_COUNT - 1 - Math.floor(rng() * 2),
        alternates: pickDistinct(rng, CUBE_TURNS, 3).map((r) => turned(base, r)),
        escape: d,
      })
      continue
    }
    const d = pick(rng, clusters).clone().add(randomUnit(rng).multiplyScalar(spread)).normalize()
    const t = rng()
    const len = (0.35 + 2.3 * Math.pow(t, 2.4)) * (1 - config.scaleSpread * 0.45 * rng())
    const w = Math.max(0.07, len * range(rng, 0.14, 0.26))
    const root = range(rng, 0.15, 0.55) + len * 0.5
    const q = aimY(d).multiply(new THREE.Quaternion().setFromAxisAngle(Y, rng() * Math.PI))
    const base: Placement = { position: d.clone().multiplyScalar(root), quaternion: q }
    g.add('crystal', {
      ...base,
      scale: [w, len, w],
      // Long crystals answer the bass, short splinters the highs.
      band: BAND_COUNT - 1 - t * BAND_COUNT,
      alternates: [
        { position: base.position.clone().multiplyScalar(0.45), quaternion: q.clone() },
        { position: base.position.clone().multiplyScalar(1.45), quaternion: q.clone() },
        turned(base, pick(rng, CUBE_TURNS)),
      ],
      escape: d,
    })
  }
  return g.root
}

// --- gyro: an armillary of spinning rings ------------------------------------
// Nested hoops and bands at quantized tilts spin continuously (band-driven,
// see MachinePart.spin) with satellites riding their rims. Rings are anchored
// and pose-less: re-aiming a spinning ring would leave its spin axis behind,
// and rings sliding off-centre under scatter read as a tangle, not a gimbal.
// Satellites jump to other 45° stations along their ring and fly outward.

export function generateGyro(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  g.add('node', {
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    scale: [0.62, 0.62, 0.62],
    band: 0,
    anchored: true,
  })
  const avail = g.remaining()
  const wanted = Math.round(avail * (0.2 + config.complexity * 0.12)) + (rng() < 0.3 ? 1 : 0)
  const ringCount = Math.max(1, Math.min(12, wanted, avail))
  const rings: { r: number; tilt: THREE.Quaternion; band: number; spin: PartSpec['spin']; type: PartType }[] = []
  let r = range(rng, 0.8, 1.0)
  const step = Math.min(0.5, Math.max(0.18, (2.9 - r) / ringCount))
  for (let i = 0; i < ringCount && !g.full(); i++) {
    // 30° tilt steps over the full half-turn keep the gimbal precise (and a
    // gimbal, not a coil); the azimuth stays free.
    const tilt = new THREE.Quaternion().setFromEuler(
      new THREE.Euler((Math.round(range(rng, -3.49, 3.49)) * Math.PI) / 6, rng() * Math.PI * 2, 0),
    )
    const normal = Y.clone().applyQuaternion(tilt)
    const band = (i / ringCount) * BAND_COUNT
    const spin = {
      axis: normal,
      rate: (rng() < 0.5 ? -1 : 1) * range(rng, 0.25, 0.9) * (1 + i * 0.15),
      group: i,
    }
    const type: PartType = rng() < 0.35 ? 'band' : 'hoop'
    g.add(type, {
      position: new THREE.Vector3(),
      quaternion: tilt,
      scale: type === 'hoop' ? [r, r, r] : [r, range(rng, 0.8, 1.6), r],
      band,
      anchored: true,
      spin,
    })
    rings.push({ r, tilt, band, spin, type })
    r += step * range(rng, 0.8, 1.2)
  }
  const STATION = Math.PI / 4
  let k = Math.floor(rng() * rings.length)
  while (!g.full()) {
    const ring = rings[k++ % rings.length]
    const kind = rng()
    const type: PartType = kind < 0.5 ? 'node' : kind < 0.8 ? 'spike' : 'disc'
    const size = type === 'node' ? range(rng, 0.06, 0.13) : 0
    const len = type === 'spike' ? range(rng, 0.3, 0.65) : 0
    const at = (angle: number): Placement => {
      const outward = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))
      const lift = type === 'spike' ? len * 0.5 : type === 'disc' ? 0.06 : 0
      const local = outward.clone().multiplyScalar(ring.r + lift)
      return {
        position: local.applyQuaternion(ring.tilt),
        quaternion: ring.tilt.clone().multiply(aimY(outward)),
      }
    }
    const station = Math.floor(rng() * 8)
    const base = at(station * STATION)
    g.add(type, {
      ...base,
      scale: type === 'node' ? [size, size, size] : type === 'spike' ? [0.45, len, 0.45] : [0.26, 1.2, 0.26],
      band: ring.band,
      alternates: pickDistinct(rng, [1, 2, 3, 4, 5, 6, 7], 3).map((m) => at((station + m) * STATION)),
      escape: base.position.clone(),
      spin: ring.spin,
    })
  }
  return g.root
}

// --- stack: a sliced totem ---------------------------------------------------
// Discs / hex plates / slabs stacked on an anchored axis with a seeded turned
// profile and a stepped twist; rare tilted or shifted slices break the order.
// Convulsions slide slices off-axis and turn them like a combination lock;
// scatter throws them sideways. Bands climb the stack: a spectrum totem.

export function generateStack(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  const height = range(rng, 3.4, 4.8)
  g.add('rod', {
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    scale: [0.1, height * 1.12, 0.1],
    band: 0,
    anchored: true,
  })
  const avail = g.remaining()
  const sliceCount = Math.max(1, Math.min(22, Math.round(avail * (0.42 + config.complexity * 0.15))))
  const primary = pick(rng, ['disc', 'hexplate', 'plate'] as const)
  const others = (['disc', 'hexplate', 'plate'] as const).filter((t) => t !== primary)
  const freq = pick(rng, [0.5, 1, 1.5, 2])
  const phase = rng()
  const power = range(rng, 0.5, 1.8)
  const rMin = range(rng, 0.2, 0.4)
  const rMax = range(rng, 0.8, 1.25)
  const twist = pick(rng, [0, Math.PI / 12, Math.PI / 8, Math.PI / 6]) * (rng() < 0.5 ? -1 : 1)
  const slices: { y: number; r: number; band: number; offset: THREE.Vector3; escape: THREE.Vector3; cohort: number }[] = []
  const flat = (a: number) => new THREE.Vector3(Math.cos(a), 0, Math.sin(a))

  for (let i = 0; i < sliceCount && !g.full(); i++) {
    const t = sliceCount === 1 ? 0.5 : i / (sliceCount - 1)
    const y = (t - 0.5) * height
    const profile = Math.pow(Math.abs(Math.sin(Math.PI * (t * freq + phase))), power)
    const r = (rMin + (rMax - rMin) * profile) * (1 - config.scaleSpread * 0.4 * rng())
    const type = rng() < 0.72 ? primary : pick(rng, others)
    const yaw = i * twist + (rng() < 0.12 ? Math.PI / 4 : 0)
    const tilt = rng() < 0.06 ? (rng() < 0.5 ? -1 : 1) * (Math.PI / 12) : 0
    const offset = rng() < 0.1 ? flat((Math.floor(rng() * 4) * Math.PI) / 2).multiplyScalar(r * 0.3) : new THREE.Vector3()
    const q = (extraYaw: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw + extraYaw, 0))
    const position = new THREE.Vector3(offset.x, y, offset.z)
    const slideDir = (Math.floor(rng() * 4) * Math.PI) / 2
    const k = range(rng, 0.6, 1.5)
    const band = t * BAND_COUNT
    g.add(type, {
      position,
      quaternion: q(0),
      scale: type === 'plate' ? [2 * r, k, 2 * r * range(rng, 0.45, 1)] : [2 * r, k, 2 * r],
      band,
      alternates: [
        { position: position.clone().add(flat(slideDir).multiplyScalar(r * 0.55)), quaternion: q(0) },
        { position: position.clone(), quaternion: q(Math.PI / 4) },
        { position: position.clone().add(flat(slideDir + Math.PI).multiplyScalar(r * 0.35)), quaternion: q(Math.PI / 2) },
      ],
      // Golden-angle sideways throw: neighbouring slices fly apart.
      escape: flat(i * 2.39996),
      cohort: i,
    })
    slices.push({ y, r, band, offset, escape: flat(i * 2.39996), cohort: i })
  }
  // Spacer collars between slices (the turned-stack rhythm: slice, collar,
  // slice); they slip sideways on convulsions like loose washers.
  for (let i = 0; i + 1 < slices.length && !g.full() && g.remaining() > slices.length * 0.15; i++) {
    const a = slices[i]
    const b = slices[i + 1]
    const rc = Math.min(a.r, b.r) * range(rng, 0.3, 0.5)
    const position = new THREE.Vector3(0, (a.y + b.y) / 2, 0)
    const q = new THREE.Quaternion()
    const dir = flat((Math.floor(rng() * 4) * Math.PI) / 2)
    g.add('disc', {
      position,
      quaternion: q,
      scale: [2 * rc, range(rng, 1.2, 2.2), 2 * rc],
      band: (a.band + b.band) / 2,
      alternates: [1, -1, 2].map((m) => ({ position: position.clone().add(dir.clone().multiplyScalar(rc * 0.8 * m)), quaternion: q.clone() })),
      escape: dir,
    })
  }
  // Studs on the slice rims.
  while (!g.full()) {
    const slice = pick(rng, slices)
    const type: PartType = rng() < 0.6 ? 'bolt' : 'node'
    const step = Math.PI / 6
    const station = Math.floor(rng() * 12)
    const at = (a: number): Placement => {
      const out = flat(a)
      return {
        position: new THREE.Vector3(slice.offset.x, slice.y, slice.offset.z).add(out.clone().multiplyScalar(slice.r)),
        quaternion: aimY(out),
      }
    }
    const base = at(station * step)
    const size = type === 'bolt' ? range(rng, 1.2, 2) : range(rng, 0.08, 0.14)
    g.add(type, {
      ...base,
      scale: [size, size, size],
      band: slice.band,
      alternates: [2, 6, 10].map((m) => at((station + m) * step)),
      // Studs ride their slice.
      escape: slice.escape,
      cohort: slice.cohort,
    })
  }
  return g.root
}

// --- spine: an articulated drive column -------------------------------------
// The vertebral S-curve rebuilt as machinery: straight shaft links joined by
// knuckles that bend by whole 15° steps. Each shaft carries a carriage of
// gears and bolted flanges (tapering tail-ward) joined by spacer sleeves;
// gears carry hydraulic struts swept tail-ward, flanges radial cooling fins.
// A carriage shares one poseLink and every alternate is a legal move of it —
// slid along its shaft to a stop, or indexed with gears and flanges turning
// against each other — so the column re-configures like a mechanism. Discs
// sit far enough apart that no pose brings two together, and the stops keep
// every disc clear of the knuckles.
// (Sliding each disc on its own clock was the first version: once the
// knuckles are cleared, a link only has room for one disc that can slide
// without hitting its neighbour, so discs either collided or thinned out.)

const KNUCKLE_STEP = Math.PI / 12
/** Disc assembly reach along its shaft: toward the link end the flange hub
 *  (0.169), toward the link start the fins (0.1) or the gear face (0.096). */
const DISC_FORE = 0.17
const DISC_AFT = 0.12
/** Centre spacing on a carriage: both reaches plus a visible gap. */
const DISC_PITCH = 0.3
/** Knuckle block half-length along a link (the block sits on the bisector). */
const KNUCKLE_REACH = 0.18
const SLIDE_MIN = 0.1
const SLIDE_MAX = 0.22
/** A sixth of a turn: no multiple of the 14 teeth, the 8 bolt heads or the
 *  22.5° carrier grid, so an indexed disc never lands on its own outline (a
 *  quarter turn did, for every 4-carrier disc and every bare flange). */
const INDEX_TURN = Math.PI / 3
/** Carrier pairs fill the 90° spots first, then the diagonals between. */
const CARRIER_RINGS = [0, 2, 1, 3, 0.5, 2.5, 1.5, 3.5].map((k) => (k * Math.PI) / 4)
const GEAR_RINGS = 4
/** Struts lean tail-ward only this far: by the time one reaches the next
 *  disc's fin band it is already past the fins' outer ends (at 20° the
 *  barrels ran through the neighbouring flange and its fins). */
const STRUT_SWEEP = Math.PI / 18
const STUD_SCALE = 0.45

interface Disc {
  center: THREE.Vector3
  axis: THREE.Vector3
  /** Outward carrier direction, perpendicular to the shaft. */
  out: THREE.Vector3
  radius: number
  t: number
  gear: boolean
  index: number
  link: number
  moves: ((p: Placement) => Placement)[]
}

export function generateSpine(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  const links = 3 + Math.round(config.complexity * 2)
  const raw = Array.from({ length: links }, () => range(rng, 0.7, 1.3))
  // Longer columns for more links: every knuckle costs clearance on both
  // sides, and at a fixed length five links left most shafts bare.
  const total = range(rng, 4.6, 5.6) + 0.5 * (links - 4)
  const sum = raw.reduce((a, b) => a + b, 0)
  const lens = raw.map((l) => (l / sum) * total)

  // Polyline: each knuckle bends by 1-2 whole steps about an axis that
  // alternates between the column's two lateral directions.
  const pts: THREE.Vector3[] = [new THREE.Vector3()]
  const dirs: THREE.Vector3[] = []
  const hinges: THREE.Vector3[] = []
  const bends: number[] = []
  let dir = Y.clone()
  for (let i = 0; i < links; i++) {
    if (i > 0) {
      const ref = i % 2 === 1 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1)
      const hinge = ref.sub(dir.clone().multiplyScalar(ref.dot(dir))).normalize()
      const steps = (1 + Math.floor(rng() * 2)) * (rng() < 0.5 ? -1 : 1)
      dir = dir.clone().applyAxisAngle(hinge, steps * KNUCKLE_STEP).normalize()
      hinges.push(hinge)
      bends.push(Math.abs(steps) * KNUCKLE_STEP)
    }
    dirs.push(dir)
    pts.push(pts[i].clone().add(dir.clone().multiplyScalar(lens[i])))
  }
  // Centre the column on its arc-length midpoint (camera framing).
  const at = (s: number) => {
    let rest = s
    for (let i = 0; i < links; i++) {
      if (rest <= lens[i] || i === links - 1) return { link: i, local: Math.min(rest, lens[i]) }
      rest -= lens[i]
    }
    return { link: links - 1, local: lens[links - 1] }
  }
  const mid = at(total / 2)
  const centre = pts[mid.link].clone().add(dirs[mid.link].clone().multiplyScalar(mid.local))
  for (const p of pts) p.sub(centre)
  g.frame.setFromEuler(new THREE.Euler(range(rng, -0.5, 0.5), rng() * Math.PI * 2, range(rng, -0.8, 0.8)))

  for (let i = 0; i < links && !g.full(); i++) {
    g.add('rod', {
      position: pts[i].clone().add(pts[i + 1]).multiplyScalar(0.5),
      quaternion: aimY(dirs[i]),
      scale: [0.2, lens[i] * 1.02, 0.2],
      band: (i / links) * BAND_COUNT,
      anchored: true,
    })
  }
  for (let i = 1; i < links && !g.full(); i++) {
    const bisector = dirs[i - 1].clone().add(dirs[i]).normalize()
    g.add('clevis', {
      position: pts[i].clone(),
      quaternion: basis(hinges[i - 1], bisector),
      scale: [0.5, 0.42, 0.42],
      band: (i / links) * BAND_COUNT,
      anchored: true,
    })
  }
  if (g.full()) return g.root

  // Room on each shaft. Toward a knuckle a disc keeps clear of the block and,
  // on the inside of the bend, of the disc across the knuckle; a free end
  // only has to keep the disc on its shaft.
  const radiusAt = (t: number) => 0.8 - 0.4 * t
  const starts = lens.map((_, i) => lens.slice(0, i).reduce((a, b) => a + b, 0))
  const clearance = (knuckle: number, reach: number) => {
    const bend = reach + radiusAt(starts[knuckle] / total) * Math.tan(bends[knuckle - 1] / 2)
    return Math.max(KNUCKLE_REACH + reach, bend) + 0.02
  }
  const room = lens.map((len, i) => {
    const lo = i === 0 ? DISC_AFT + 0.03 : clearance(i, DISC_AFT)
    const hi = i === links - 1 ? DISC_FORE + 0.03 : clearance(i + 1, DISC_FORE)
    const span = len - lo - hi
    return { lo, span, cap: span >= 2 * SLIDE_MIN ? Math.floor((span - 2 * SLIDE_MIN) / DISC_PITCH) + 1 : 0 }
  })
  const capacity = room.reduce((a, r) => a + r.cap, 0)
  const discCount = Math.min(capacity, Math.max(1, Math.round(g.remaining() * 0.3)))
  // Spread the discs over the column, then lay each carriage out on its shaft.
  const perLink = room.map(() => 0)
  for (let k = 0; k < discCount; k++) {
    let slot = Math.floor(((k + 0.5) * capacity) / discCount)
    for (let i = 0; i < links; i++) {
      if (slot < room[i].cap) { perLink[i]++; break }
      slot -= room[i].cap
    }
  }
  const gearEvery = pick(rng, [2, 3, 4])
  const discs: Disc[] = []
  for (let i = 0; i < links; i++) {
    const n = perLink[i]
    if (n === 0) continue
    const { lo, span } = room[i]
    const stop = Math.min(SLIDE_MAX, (span - (n - 1) * DISC_PITCH) / 2)
    const step = n > 1 ? (span - 2 * stop) / (n - 1) : 0
    const axis = dirs[i]
    const lateral = i > 0 ? hinges[i - 1] : new THREE.Vector3(1, 0, 0).sub(axis.clone().multiplyScalar(axis.x)).normalize()
    const slide = (k: number) => (p: Placement): Placement => ({
      position: p.position.clone().add(axis.clone().multiplyScalar(stop * k)),
      quaternion: p.quaternion.clone(),
    })
    for (let m = 0; m < n; m++) {
      const along = lo + stop + (n > 1 ? m * step : (span - 2 * stop) / 2)
      const index = discs.length
      const t = (starts[i] + along) / total
      const center = pts[i].clone().add(axis.clone().multiplyScalar(along))
      const gear = index % gearEvery === 0
      // Gears and flanges index against each other, like meshing stages.
      const turn = new THREE.Quaternion().setFromAxisAngle(axis, gear ? INDEX_TURN : -INDEX_TURN)
      const indexed = (p: Placement): Placement => ({
        position: p.position.clone().sub(center).applyQuaternion(turn).add(center),
        quaternion: turn.clone().multiply(p.quaternion),
      })
      discs.push({
        center, axis, t, gear, index, link: i,
        out: lateral.clone().applyAxisAngle(axis, index % 2 === 0 ? 0 : Math.PI / 2),
        radius: radiusAt(t) * (1 - config.scaleSpread * 0.3 * rng()),
        moves: [slide(1), slide(-1), indexed],
      })
    }
  }

  for (const d of discs) {
    if (g.full()) break
    const spinPhase = new THREE.Quaternion().setFromAxisAngle(Y, rng() * Math.PI * 2)
    addToDisc(g, d, d.gear ? 'gear' : 'flange', {
      position: d.center.clone(),
      quaternion: aimY(d.axis).multiply(spinPhase),
      scale: d.gear ? [d.radius * 2, 1.6, d.radius * 2] : [d.radius * 2, 1.3, d.radius * 2],
    })
  }
  // Spacer sleeves between neighbours on a carriage, face to face.
  for (let k = 1; k < discs.length && !g.full(); k++) {
    const [a, b] = [discs[k - 1], discs[k]]
    if (a.link !== b.link) continue
    const from = a.gear ? 0.096 : 0.169
    const to = b.center.distanceTo(a.center) - (b.gear ? 0.096 : 0.078)
    addToDisc(g, a, 'piston', {
      position: a.center.clone().add(a.axis.clone().multiplyScalar((from + to) / 2)),
      quaternion: aimY(a.axis),
      scale: [0.3, to - from, 0.3],
    })
  }

  // Carriers ring by ring over every disc, so any budget spreads evenly:
  // strut pairs on gears (barrel and rod), fin pairs on flanges.
  for (let ring = 0; ring < CARRIER_RINGS.length && !g.full(); ring++) {
    for (const d of discs) {
      if (d.gear && ring >= GEAR_RINGS) continue
      for (const sign of [1, -1]) {
        if (g.full()) break
        const out = d.out.clone().applyAxisAngle(d.axis, CARRIER_RINGS[ring]).multiplyScalar(sign)
        if (d.gear) {
          const len = (1.1 - 0.5 * d.t) * range(rng, 0.85, 1.1)
          const sweep = out.clone().multiplyScalar(Math.cos(STRUT_SWEEP)).add(d.axis.clone().multiplyScalar(Math.sin(STRUT_SWEEP)))
          const base = d.center.clone().add(out.clone().multiplyScalar(d.radius * 0.55))
          addToDisc(g, d, 'piston', {
            position: base.clone().add(sweep.clone().multiplyScalar(len * 0.3)),
            quaternion: aimY(sweep),
            scale: [0.14, len * 0.6, 0.14],
          })
          if (g.full()) break
          addToDisc(g, d, 'rod', {
            position: base.clone().add(sweep.clone().multiplyScalar(len * 0.775)),
            quaternion: aimY(sweep),
            scale: [0.056, len * 0.45, 0.056],
          })
        } else {
          const fin = (0.55 - 0.2 * d.t) * range(rng, 0.85, 1.1)
          addToDisc(g, d, 'fin', {
            position: d.center.clone().add(out.clone().multiplyScalar(d.radius * 0.5 + fin / 2)),
            quaternion: basis(out, d.axis),
            // Fin box is 0.6 tall: 0.2 along the shaft stays inside DISC_AFT.
            scale: [fin, 0.2 / 0.6, 1],
          })
        }
      }
    }
  }
  // Bolt circles on the gear faces take whatever is left, each circle a step
  // further in and turned, so every stud gets its own spot. In the UI range
  // (≤ 120 parts) the carriers above usually absorb the whole budget.
  const gears = discs.filter((d) => d.gear)
  for (let n = 0; !g.full(); n++) {
    const d = gears[n % gears.length]
    const circle = Math.floor(n / (8 * gears.length))
    const spot = Math.floor(n / gears.length) % 8
    const radial = d.out.clone().applyAxisAngle(d.axis, ((spot + 0.5 + (circle % 7) / 7) * Math.PI) / 4)
    addToDisc(g, d, 'bolt', {
      position: d.center.clone()
        .add(radial.multiplyScalar(d.radius * (0.66 - 0.16 * (Math.floor(circle / 7) % 3))))
        .add(d.axis.clone().multiplyScalar(0.096)),
      quaternion: aimY(d.axis),
      scale: [STUD_SCALE, STUD_SCALE, STUD_SCALE],
    })
  }
  return g.root
}

/** A part riding disc `d`: it moves with the disc's carriage and scatters
 *  with the disc. */
function addToDisc(g: Grammar, d: Disc, type: PartType, place: Placement & { scale: Vec3 }): void {
  g.add(type, {
    ...place,
    band: d.t * BAND_COUNT,
    alternates: d.moves.map((move) => move(place)),
    escape: d.out.clone(),
    cohort: d.index,
    poseLink: d.link,
  })
}

/** Orientation whose local X and Y are the given (perpendicular) axes. */
function basis(x: THREE.Vector3, y: THREE.Vector3): THREE.Quaternion {
  const xn = x.clone().sub(y.clone().multiplyScalar(x.dot(y))).normalize()
  const yn = y.clone().normalize()
  const z = new THREE.Vector3().crossVectors(xn, yn)
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xn, yn, z))
}

// --- actuator: a bolted hub with articulated hydraulic arms -----------------
// The organism's reaching silhouette rebuilt as machinery: a machined housing
// on a turning bolted ring, with arms of barrel / rod / knuckle segments that
// end in a gripper or a spike. Each arm bends in one plane by whole 22.5°
// steps; every alternate is a complete arm configuration (reaching, folded,
// countered) with its own shoulder angle, so the whole arm moves on every
// switch, and the arm's parts share a poseLink, so a convulsion snaps the
// whole arm into a new configuration with every joint still attached.

const JOINT_STEP = Math.PI / 8
/** Turning ring under the housing: profile y -0.06..0.13 at unit scale. */
const RING_THICKNESS = 1.1
const RING_LO = -0.06 * RING_THICKNESS
const RING_HI = 0.13 * RING_THICKNESS

interface ArmFrame {
  start: THREE.Vector3
  dir: THREE.Vector3
  q: THREE.Quaternion
}

interface Arm {
  index: number
  root: THREE.Vector3
  lens: number[]
  widths: number[]
  /** configs[k][j]: segment j's frame in configuration k (0 = primary). */
  configs: ArmFrame[][]
  band: number
}

export function generateActuator(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  const hub = range(rng, 0.58, 0.74)
  const origin = new THREE.Vector3()
  const still = new THREE.Quaternion()
  g.add('housing', { position: origin, quaternion: still, scale: [hub * 2, hub * 1.8, hub * 2], band: 0, anchored: true })
  const ringReach = hub * 1.4
  if (!g.full()) {
    g.add('flange', {
      position: origin, quaternion: still, scale: [ringReach * 2, RING_THICKNESS, ringReach * 2], band: 1, anchored: true,
      spin: { axis: Y, rate: 0.35, group: 0 },
    })
  }
  /** Does any segment, in any configuration, pass through the turning ring
   *  where it shows outside the housing shell? */
  const crossesRing = (configs: ArmFrame[][], lens: number[], widths: number[]) =>
    configs.some((frames) => frames.some((f, j) => {
      const r = widths[j] / 2
      const a = f.start
      const d = f.dir.clone().multiplyScalar(lens[j])
      // Stretch of the segment (s in 0..1) within the ring's padded height.
      let s0 = 0
      let s1 = 1
      if (Math.abs(d.y) < 1e-9) {
        if (a.y <= RING_LO - r || a.y >= RING_HI + r) return false
      } else {
        const t0 = (RING_LO - r - a.y) / d.y
        const t1 = (RING_HI + r - a.y) / d.y
        s0 = Math.max(0, Math.min(t0, t1))
        s1 = Math.min(1, Math.max(t0, t1))
        if (s0 >= s1) return false
      }
      // Horizontal distance from the axis is convex along the segment: its
      // range there runs from the closest point to the farther end.
      const radial = (s: number) => Math.hypot(a.x + d.x * s, a.z + d.z * s)
      const flat = d.x * d.x + d.z * d.z
      const closest = flat > 1e-12 ? Math.min(s1, Math.max(s0, -(a.x * d.x + a.z * d.z) / flat)) : s0
      return Math.max(radial(s0), radial(s1)) > hub && radial(closest) < ringReach + r
    }))

  let segs = 2 + Math.round(config.complexity * 2)
  const avail = g.remaining()
  let armCount = Math.floor((avail * 0.8) / (segs * 3))
  if (armCount > 9) {
    segs = Math.min(5, segs + 1)
    armCount = Math.floor((avail * 0.8) / (segs * 3))
  }
  armCount = Math.min(9, armCount)
  if (armCount === 0 && avail >= 3) {
    armCount = 1
    segs = Math.min(segs, Math.floor(avail / 3))
  }

  const arms: Arm[] = []
  const phase = rng() * Math.PI * 2
  for (let i = 0; i < armCount; i++) {
    // Fibonacci directions keep arms apart; the jitter keeps them alien.
    const z = 1 - (2 * (i + 0.5)) / armCount
    const r = Math.sqrt(Math.max(0, 1 - z * z))
    const a = i * 2.39996 + phase
    const fib = new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a))
    const away = z > 0 || (z === 0 && i % 2 === 0) ? 1 : -1
    const size = 1 - config.scaleSpread * 0.3 * rng()
    const lens: number[] = []
    const widths: number[] = []
    for (let j = 0; j < segs; j++) {
      lens.push((j === 0 ? range(rng, 0.85, 1.1) : lens[j - 1] * range(rng, 0.74, 0.86)) * (j === 0 ? size : 1))
      widths.push(j === 0 ? range(rng, 0.26, 0.32) * size : widths[j - 1] * 0.82)
    }
    // An arm that would pass through the turning ring is re-drawn, each try
    // tipped further from the ring plane: a stationary barrel with bolt heads
    // sweeping through it reads as a rendering fault, not a mechanism. Near
    // the poles no configuration reaches the ring, so it settles within a few
    // tries; the cap only keeps a pathological draw from hanging generation.
    let root = new THREE.Vector3()
    let configs: ArmFrame[][] = []
    for (let attempt = 0; attempt < 16; attempt++) {
      const d = fib.clone().add(randomUnit(rng).multiplyScalar(0.25)).normalize()
      if (attempt > 0) d.y = away * Math.min(0.97, Math.max(Math.abs(d.y), 0.2 + attempt * 0.12))
      d.normalize()
      let hinge = new THREE.Vector3().crossVectors(d, randomUnit(rng))
      if (hinge.lengthSq() < 1e-4) hinge = new THREE.Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? Y : AXES[0])
      hinge.normalize()
      const curl = rng() < 0.5 ? -1 : 1
      const shoulder = Math.floor(rng() * 3) - 1
      // Four distinct shoulder angles, whatever the curl.
      const primary = lens.map((_, j) => (j === 0 ? shoulder : curl * (1 + Math.floor(rng() * 2))) * JOINT_STEP)
      const reach = lens.map((_, j) => (j === 0 ? shoulder - curl : 0) * JOINT_STEP)
      const folded = lens.map((_, j) => (j === 0 ? shoulder + curl : (j % 2 === 1 ? curl : -curl) * 3) * JOINT_STEP)
      const counter = lens.map((_, j) => (j === 0 ? shoulder - 2 * curl : -curl * (1 + Math.floor(rng() * 2))) * JOINT_STEP)
      root = d.clone().multiplyScalar(hub * 0.9)
      const chain = (angles: number[]): ArmFrame[] => {
        const frames: ArmFrame[] = []
        let pos = root.clone()
        let dir = d.clone()
        for (let j = 0; j < segs; j++) {
          dir = dir.clone().applyAxisAngle(hinge, angles[j]).normalize()
          frames.push({ start: pos.clone(), dir: dir.clone(), q: basis(hinge, dir) })
          pos = pos.clone().add(dir.clone().multiplyScalar(lens[j]))
        }
        return frames
      }
      configs = [primary, reach, folded, counter].map(chain)
      if (!crossesRing(configs, lens, widths)) break
    }
    arms.push({ index: i, root, lens, widths, configs, band: (i / Math.max(1, armCount)) * BAND_COUNT })
  }

  const tools: PartType[] = ['claw', 'claw', 'spike', 'antenna']
  for (const arm of arms) {
    const tool = pick(rng, tools)
    for (let j = 0; j < segs && !g.full(); j++) {
      const L = arm.lens[j]
      const w = arm.widths[j]
      const last = j === segs - 1
      addArmPart(g, arm, j, 'piston', L * 0.3, [w, L * 0.6, w])
      if (!g.full()) addArmPart(g, arm, j, 'rod', L * 0.775, [w * 0.34, L * 0.45, w * 0.34])
      if (g.full()) break
      if (!last) addArmPart(g, arm, j, 'clevis', L, [w * 1.2, w, w])
      else if (tool === 'claw') addArmPart(g, arm, j, 'claw', L + w * 0.15, [w * 1.5, w * 1.5, w * 1.5])
      else if (tool === 'spike') addArmPart(g, arm, j, 'spike', L + L * 0.25, [w * 1.4, L * 0.5, w * 1.4])
      else addArmPart(g, arm, j, 'antenna', L + L * 0.35, [w * 0.5, L * 0.7, w * 0.5])
    }
  }

  // Remaining budget: valve blocks riding the barrels, bolts on the housing.
  // Stud spots are dealt from a shuffled deck so no two bolts share one; arms
  // exist whenever more than two parts remain, so the deck never runs dry
  // without valve blocks to take over.
  const studs = pickDistinct(rng, Array.from({ length: 48 }, (_, n) => n), 48)
  for (let k = 0; !g.full(); k++) {
    if (arms.length > 0 && (k % 3 !== 2 || studs.length === 0)) {
      const arm = arms[Math.floor(rng() * arms.length)]
      const j = Math.floor(rng() * segs)
      const w = arm.widths[j]
      const side = (rng() < 0.5 ? -1 : 1) * (w * 0.5 + w * 0.3)
      addArmPart(g, arm, j, 'greeble', arm.lens[j] * range(rng, 0.15, 0.45), [w * 2, w * 2, w * 2], side)
    } else {
      const spot = studs.pop()!
      const lat = ((spot % 4) - 1.5) * 0.45
      const lon = (Math.floor(spot / 4) * Math.PI) / 6
      const normal = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon))
      g.add('bolt', {
        position: new THREE.Vector3(normal.x * hub * 0.98, normal.y * hub * 0.88, normal.z * hub * 0.98),
        quaternion: aimY(normal),
        scale: [1.5, 1.5, 1.5],
        band: 0,
        anchored: true,
      })
    }
  }
  return g.root
}

/** One part on segment j of an arm, `along` from the segment start (and
 *  `side` off the barrel, across the hinge plane), in every configuration. */
function addArmPart(g: Grammar, arm: Arm, j: number, type: PartType, along: number, scale: Vec3, side = 0): void {
  const place = (frame: ArmFrame): Placement => {
    const across = new THREE.Vector3(0, 0, 1).applyQuaternion(frame.q)
    return {
      position: frame.start.clone().add(frame.dir.clone().multiplyScalar(along)).add(across.multiplyScalar(side)),
      quaternion: frame.q.clone(),
    }
  }
  const [primary, ...alternates] = arm.configs.map((frames) => place(frames[j]))
  g.add(type, {
    ...primary,
    scale,
    band: arm.band,
    alternates,
    escape: arm.root.clone(),
    cohort: arm.index,
    poseLink: arm.index,
  })
}

// --- voxel: a quantized mass -------------------------------------------------
// Surface cells of a few seeded ellipsoids (one carved out at higher
// complexity), scaled so the surface matches the part budget. Convulsions
// slide voxels by whole cells along an axis; scatter is axis-aligned.

export function generateVoxel(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  // Fewer voxels -> bigger cells, so every budget frames like the machine
  // (a 14-voxel mass at 0.35 cells was a speck at the default distance).
  const target = g.remaining()
  const cell = range(rng, 0.26, 0.34) * Math.min(2.4, 1.1 * Math.pow(120 / Math.max(1, target), 0.35))
  const blobs = Array.from({ length: 2 + Math.floor(rng() * 3) }, () => ({
    c: [range(rng, -2, 2), range(rng, -2, 2), range(rng, -2, 2)],
    r: [range(rng, 1.4, 3.2), range(rng, 1.4, 3.2), range(rng, 1.4, 3.2)],
  }))
  const carve = config.complexity > 0.4
    ? { c: [range(rng, -1.5, 1.5), range(rng, -1.5, 1.5), range(rng, -1.5, 1.5)], r: [range(rng, 1, 2), range(rng, 1, 2), range(rng, 1, 2)] }
    : null
  const field = (x: number, y: number, z: number, k: number) => {
    const dist = (b: { c: number[]; r: number[] }) =>
      ((x / k - b.c[0]) / b.r[0]) ** 2 + ((y / k - b.c[1]) / b.r[1]) ** 2 + ((z / k - b.c[2]) / b.r[2]) ** 2
    let f = -Infinity
    for (const b of blobs) f = Math.max(f, 1 - dist(b))
    if (carve) f = Math.min(f, dist(carve) - 1)
    return f
  }
  const surfaceAt = (k: number) => {
    const lim = Math.ceil(6 * k) + 1
    const out: { c: Vec3; f: number }[] = []
    for (let x = -lim; x <= lim; x++) {
      for (let y = -lim; y <= lim; y++) {
        for (let z = -lim; z <= lim; z++) {
          const f = field(x, y, z, k)
          if (f <= 0) continue
          const open = LATTICE_DIRS.some((d) => field(x + d[0], y + d[1], z + d[2], k) <= 0)
          if (open) out.push({ c: [x, y, z], f })
        }
      }
    }
    return out
  }
  // Surface grows ~k^2: a few secant steps land it near the budget. Keep the
  // tightest surface that still covers the budget — undershooting would turn
  // the remainder into debris.
  let k = 1
  let surface = surfaceAt(k)
  let best = surface
  const better = (s: typeof surface) =>
    (s.length >= target && (best.length < target || s.length < best.length)) ||
    (best.length < target && s.length > best.length)
  for (let it = 0; it < 6 && surface.length > 0; it++) {
    const ratio = (target * 1.1) / surface.length
    if (ratio > 0.85 && ratio < 1.3) break
    k = Math.min(3, Math.max(0.25, k * Math.sqrt(ratio)))
    surface = surfaceAt(k)
    if (better(surface)) best = surface
  }
  surface = best.length >= target || best.length >= surface.length ? best : surface
  // Noise drawn in scan order BEFORE sorting: a comparator that consumed the
  // rng would tie determinism to the engine's sort algorithm.
  const ranked = surface.map((s) => ({ c: s.c, score: s.f + rng() * 0.35 }))
  ranked.sort((a, b) => b.score - a.score)
  const chosen = ranked.slice(0, target).map((s) => s.c)
  // Debris: when the budget outruns the surface, loose cells orbit the mass
  // just outside its own radius.
  let shapeR = 1
  for (const c of chosen) shapeR = Math.max(shapeR, Math.hypot(c[0], c[1], c[2]))
  while (chosen.length < target) {
    const d = randomUnit(rng).multiplyScalar(shapeR + range(rng, 1.5, 3))
    chosen.push([Math.round(d.x), Math.round(d.y), Math.round(d.z)])
  }
  const centroid = new THREE.Vector3()
  for (const c of chosen) centroid.add(new THREE.Vector3(c[0], c[1], c[2]))
  centroid.divideScalar(Math.max(1, chosen.length)).round()
  let yMin = Infinity
  let yMax = -Infinity
  for (const c of chosen) {
    yMin = Math.min(yMin, c[1])
    yMax = Math.max(yMax, c[1])
  }
  g.frame.setFromEuler(new THREE.Euler(range(rng, -0.4, 0.4), rng() * Math.PI * 2, range(rng, -0.3, 0.3)))
  const size = cell * 0.9
  for (const c of chosen) {
    const local = new THREE.Vector3(c[0], c[1], c[2]).sub(centroid)
    const position = local.clone().multiplyScalar(cell)
    const q = new THREE.Quaternion()
    const slides = pickDistinct(rng, LATTICE_DIRS, 3).map((d) => {
      const n = rng() < 0.2 ? 2 : 1
      return {
        position: position.clone().add(new THREE.Vector3(d[0], d[1], d[2]).multiplyScalar(cell * n)),
        quaternion: q.clone(),
      }
    })
    const ax = Math.abs(local.x) >= Math.abs(local.y) && Math.abs(local.x) >= Math.abs(local.z) ? 0 : Math.abs(local.y) >= Math.abs(local.z) ? 1 : 2
    const escape = new THREE.Vector3()
    const sign = local.getComponent(ax) >= 0 ? 1 : -1
    escape.setComponent(ax, sign)
    g.add('voxel', {
      position,
      quaternion: q,
      scale: [size, size, size],
      band: ((c[1] - yMin) / Math.max(1, yMax - yMin)) * (BAND_COUNT - 0.001),
      alternates: slides,
      escape,
      // Six slabs (axis x sign) part along their axis as rigid blocks.
      cohort: ax * 2 + (sign > 0 ? 1 : 0),
    })
  }
  return g.root
}

/** Build the part tree for config.pattern. */
export function generatePattern(config: MachineConfig): MachinePart {
  switch (config.pattern) {
    case 'actuator':
      return generateActuator(config)
    case 'lattice':
      return generateLattice(config)
    case 'shard':
      return generateShard(config)
    case 'gyro':
      return generateGyro(config)
    case 'stack':
      return generateStack(config)
    case 'spine':
      return generateSpine(config)
    case 'voxel':
      return generateVoxel(config)
    case 'machine':
    default:
      return generateMachine(config)
  }
}
