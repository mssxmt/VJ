// Construction grammars for the patterns beyond machine (the newer ones live
// in ./grammars, built on ./grammarKit). Each returns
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
import { pick, range } from '../lib/random'
import { BAND_COUNT } from '../audio/bands'
import { generateMachine, type MachineConfig, type MachinePart, type PartType } from './generate'
import { AXES, CUBE_TURNS, Grammar, Y, aimY, pickDistinct, randomUnit, turned, type PartSpec, type Placement, type Vec3 } from './grammarKit'
import { generateAccelerator } from './grammars/accelerator'
import { generateSatellite } from './grammars/satellite'
import { generateStation } from './grammars/station'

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
    case 'satellite':
      return generateSatellite(config)
    case 'lattice':
      return generateLattice(config)
    case 'shard':
      return generateShard(config)
    case 'gyro':
      return generateGyro(config)
    case 'stack':
      return generateStack(config)
    case 'station':
      return generateStation(config)
    case 'accelerator':
      return generateAccelerator(config)
    case 'voxel':
      return generateVoxel(config)
    case 'machine':
    default:
      return generateMachine(config)
  }
}
