// Satellite grammar: a faceted bus between two equipment decks, accordion
// solar wings on drive yokes, a high-gain dish on a gimbal boom, a gimballed
// thruster cluster, hinged radiators, star trackers and tanks. Every pose is a
// legal state of a real mechanism (wing fold and drive, dish gimbal, nozzle
// gimbal, radiator hinge, equipment turntable) at quantized angles, and pose 0
// is the deployed home the convulsions keep reforming to.
import * as THREE from 'three'
import { pick, range } from '../../lib/random'
import type { MachineConfig, MachinePart, PartType } from '../generate'
import { Grammar, Y, aimY, basis, type PartSpec, type Placement, type Vec3 } from '../grammarKit'

const DEG = Math.PI / 180
const X = new THREE.Vector3(1, 0, 0)
const Z = new THREE.Vector3(0, 0, 1)
const POSES = [0, 1, 2, 3] as const

/** Farthest a wing tip may reach from the bus axis. Framing (p90 radius) and
 *  the spacing of formation copies both scale with it. */
const WING_REACH = 2.9
const ROW_GAP = 0.05

type Face = 'px' | 'nx' | 'pz' | 'nz'
const FACES: readonly Face[] = ['px', 'nx', 'pz', 'nz']
const NORMAL: Record<Face, THREE.Vector3> = { px: X, nx: X.clone().negate(), pz: Z, nz: Z.clone().negate() }

interface Layout {
  faces: Face[]
  /** Per-wing root height in bus half-heights (default: one seeded height). */
  heights?: number[]
}
// Pair twice: the classic silhouette should be the most common one.
const LAYOUTS: readonly Layout[] = [
  { faces: ['px', 'nx'] },
  { faces: ['px', 'nx'] },
  { faces: ['px', 'nx'], heights: [0.28, -0.28] },
  { faces: ['px', 'nx', 'nz'] },
  { faces: ['px', 'nx', 'pz', 'nz'] },
]

/** Cells of the top deck's 3 x 3 equipment grid, centre outward: partial
 *  budgets fill the middle first. */
const CELLS: readonly (readonly [number, number])[] = [
  [0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1],
]
/** Bolt slots along a deck edge, spread so a partial row still rings the deck. */
const BOLT_ORDER = [0, 11, 5, 6, 2, 9, 3, 8, 1, 10, 4, 7]

interface Wing {
  w: THREE.Vector3
  root: THREE.Vector3
  link: number
  band: number
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const turn = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle)
const still = (position: THREE.Vector3, quaternion = new THREE.Quaternion()): Placement[] => [{ position, quaternion }]

export function generateSatellite(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  const budget = Math.max(2, Math.round(config.partCount))

  // Every seeded choice is drawn before the first add: add() draws reactivity
  // from the same stream, so a later draw would build a different craft at
  // every role budget of one seed.
  const hx = range(rng, 0.55, 0.7)
  const hz = hx * range(rng, 0.9, 1.1)
  const hy = range(rng, 0.46, 0.64)
  const lip = range(rng, 0.05, 0.09)
  const deckT = range(rng, 0.07, 0.1)
  const layout = pick(rng, LAYOUTS)
  const wingY = pick(rng, [-0.25, 0, 0.25]) * hy
  const wingLength = range(rng, 1.3, 2.0)
  const wingWidth = range(rng, 0.75, 1.7)
  const Ly = range(rng, 0.3, 0.4)
  const psi0 = pick(rng, [0, 30, 60, 90]) * DEG
  // Pose table shared by every wing: deployed, half folded, stowed, feathered.
  // The drive differs in every pose so the yoke moves with its panels.
  const fold = [0, pick(rng, [35, 45]), pick(rng, [65, 75]), 0].map((d) => d * DEG)
  const drive = [0, pick(rng, [30, 45]), -pick(rng, [30, 45]), 90].map((d) => d * DEG)
  const dishD = range(rng, 0.62, 0.84)
  const clevisS = range(rng, 0.15, 0.19)
  const boomW = range(rng, 0.055, 0.075)
  const boomLen = range(rng, 0.45, 0.62)
  const az0 = Math.floor(rng() * 8) * 45 * DEG
  const azStep = pick(rng, [75, 105, 135]) * DEG
  const elevation = [pick(rng, [40, 50]), pick(rng, [25, 30]), pick(rng, [60, 70]), pick(rng, [35, 55])].map((d) => d * DEG)
  const sideDish = rng() < 0.3
  const footRoll = rng()
  const thrusterS = range(rng, 0.2, 0.26)
  const gimbal = pick(rng, [12, 16]) * DEG
  const radOpen = [pick(rng, [15, 25]), 50, 80, 35].map((d) => d * DEG)
  const radLen = hy * range(rng, 1.25, 1.5)
  const radWidth = range(rng, 0.6, 0.8)
  const trackerS = range(rng, 0.2, 0.26)
  const trackerDiag = rng() < 0.5
  const tankD = range(rng, 0.2, 0.26)
  const tankL = range(rng, 0.3, 0.42)
  const equipment = CELLS.map(() => ({
    fx: range(rng, 0.4, 0.62),
    fz: range(rng, 0.4, 0.62),
    h: pick(rng, [0.07, 0.11, 0.16]),
    phase: Math.floor(rng() * 2),
  }))
  const ventS = range(rng, 0.3, 0.38)
  const magL = range(rng, 0.32, 0.42)
  g.frame.setFromEuler(new THREE.Euler(
    pick(rng, [-30, -15, 0, 15, 30]) * DEG,
    Math.floor(rng() * 12) * 30 * DEG,
    pick(rng, [-15, 0, 15]) * DEG,
  ))

  const put = (type: PartType, poses: Placement[], scale: Vec3, band: number, extra: Partial<PartSpec> = {}) => {
    if (g.full()) return false
    g.add(type, { ...poses[0], scale, band, alternates: poses.length > 1 ? poses.slice(1) : undefined, ...extra })
    return true
  }

  const depthOf = (f: Face) => (f === 'px' || f === 'nx' ? hx : hz)
  const acrossOf = (f: Face) => (f === 'px' || f === 'nx' ? hz : hx)
  const top = hy + deckT
  const pitchX = 0.54 * hx
  const pitchZ = 0.54 * hz

  // Cohorts: rigid scatter blocks that separate like stages.
  const TOP_BLOCK = 12
  const BOTTOM_BLOCK = 13
  const DISH_LINK = 10
  const THRUSTER_LINK = 11
  const MAG_LINK = 14

  // --- Wings ----------------------------------------------------------------
  const wingFaces = layout.faces
  const wings: Wing[] = wingFaces.map((f, k) => ({
    w: NORMAL[f],
    root: NORMAL[f].clone().multiplyScalar(depthOf(f)).add(v3(0, layout.heights ? layout.heights[k] * hy : wingY, 0)),
    link: 1 + k,
    band: 2 + (k % 3),
  }))
  // The wing's envelope is part of the seeded design; the budget only decides
  // how finely it is cut into panels (about half of what the core leaves), so
  // every role of a seed shows the same craft, denser as the budget grows.
  const deepest = Math.max(...wingFaces.map(depthOf))
  const Lw = Math.min(wingLength, WING_REACH - deepest - Ly)
  const perWing = Math.max(1, Math.min(15, Math.round(((budget - 6) * 0.5) / wings.length)))
  const rows = Math.min(3, Math.max(Math.ceil(perWing / 5), Math.round(Math.sqrt((perWing * wingWidth) / Lw))))
  const length = Math.max(1, Math.min(5, Math.round(perWing / rows)))
  const L = Lw / length
  const W = (wingWidth - (rows - 1) * ROW_GAP) / rows
  const span = wingWidth
  const rowOrder = rows === 3 ? [1, 0, 2] : rows === 2 ? [0, 1] : [0]

  const wingAxes = (wing: Wing, k: number) => {
    const n = Y.clone().applyAxisAngle(wing.w, psi0 + drive[k])
    return { n, s: new THREE.Vector3().crossVectors(wing.w, n) }
  }
  const yokePoses = (wing: Wing): Placement[] =>
    POSES.map((k) => ({
      position: wing.root.clone().addScaledVector(wing.w, Ly / 2),
      quaternion: basis(wing.w, wingAxes(wing, k).n),
    }))
  // Accordion: panel j leaves its hinge at +/- the fold angle alternately, so
  // every hinge line stays parallel to the yoke's and the folded wing zigzags.
  const panelPoses = (wing: Wing, i: number, r: number): Placement[] =>
    POSES.map((k) => {
      const { n, s } = wingAxes(wing, k)
      const c = Math.cos(fold[k])
      const sn = Math.sin(fold[k])
      const sign = (j: number) => (j % 2 === 0 ? 1 : -1)
      const dir = (j: number) => wing.w.clone().multiplyScalar(c).addScaledVector(n, sign(j) * sn)
      const hinge = wing.root.clone().addScaledVector(wing.w, Ly)
      for (let j = 0; j < i; j++) hinge.addScaledVector(dir(j), L)
      const d = dir(i)
      const normal = wing.w.clone().multiplyScalar(-sign(i) * sn).addScaledVector(n, c)
      return {
        position: hinge.addScaledVector(d, L / 2).addScaledVector(s, (r - (rows - 1) / 2) * (W + ROW_GAP)),
        quaternion: basis(d, normal),
      }
    })
  const wingExtra = (wing: Wing): Partial<PartSpec> => ({ escape: wing.w, cohort: wing.link, poseLink: wing.link })
  const panels = new Set<string>()
  const addYoke = (wing: Wing) => put('satYoke', yokePoses(wing), [Ly, 1, span], wing.band, wingExtra(wing))
  const addPanel = (wi: number, i: number, r: number) => {
    const key = `${wi}:${i}:${r}`
    if (i >= length || panels.has(key) || (i > 0 && !panels.has(`${wi}:${i - 1}:${r}`))) return
    if (put('satPanel', panelPoses(wings[wi], i, r), [L, 1, W], wings[wi].band, wingExtra(wings[wi]))) panels.add(key)
  }

  // --- Dish -------------------------------------------------------------------
  const free = FACES.filter((f) => !wingFaces.includes(f))
  const dishFace = sideDish && free.length > 0 ? free[0] : null
  const radiatorFaces = free.filter((f) => f !== dishFace).slice(0, 2)
  const rim = 0.52 * dishD
  let foot: THREE.Vector3
  let up: THREE.Vector3
  let ref: THREE.Vector3
  let boomL: number
  if (dishFace) {
    // Side boom canted up off a free face; long enough that no aim brings the
    // rim back to the bus or the deck lip.
    const f = NORMAL[dishFace]
    up = f.clone().multiplyScalar(Math.cos(20 * DEG)).addScaledVector(Y, Math.sin(20 * DEG))
    foot = f.clone().multiplyScalar(depthOf(dishFace)).addScaledVector(Y, -0.3 * hy)
    ref = Y.clone().addScaledVector(up, -up.y).normalize()
    boomL = Math.max(boomLen + 0.15, rim + 0.42)
  } else {
    const cells: [number, number][] = [[0, 0]]
    if (!wingFaces.includes('pz')) cells.push([0, 1])
    if (!wingFaces.includes('nz')) cells.push([0, -1])
    const [ci, cj] = cells[Math.floor(footRoll * cells.length)]
    foot = v3(ci * pitchX, top, cj * pitchZ)
    up = Y.clone()
    ref = X.clone()
    // The lowest aim (25 deg) swings the rim this far below the pivot.
    boomL = Math.max(boomLen, rim + 0.12)
  }
  const footCell = dishFace ? null : `${Math.round(foot.x / pitchX)}:${Math.round(foot.z / pitchZ)}`
  const pivot = foot.clone().addScaledVector(up, boomL + 0.35 * clevisS)
  const arm = 0.47 * clevisS + 0.125 * dishD + 0.01
  const heading = (k: number) => ref.clone().applyAxisAngle(up, az0 + k * azStep)
  const clevisPoses = POSES.map((k) => ({
    position: pivot.clone(),
    quaternion: basis(new THREE.Vector3().crossVectors(up, heading(k)), up),
  }))
  const dishPoses = POSES.map((k) => {
    const a = heading(k).multiplyScalar(Math.cos(elevation[k])).addScaledVector(up, Math.sin(elevation[k]))
    return { position: pivot.clone().addScaledVector(a, arm), quaternion: aimY(a) }
  })
  const dishBlock: Partial<PartSpec> = { escape: up, cohort: DISH_LINK }
  const addBoom = () =>
    put('satBoom', still(foot.clone().addScaledVector(up, boomL / 2), aimY(up)), [boomW, boomL, boomW], 5, dishBlock)
  const addDish = () => put('satDish', dishPoses, [dishD, dishD, dishD], 5, { ...dishBlock, poseLink: DISH_LINK })
  const addClevis = () => put('clevis', clevisPoses, [clevisS, clevisS, clevisS], 5, { ...dishBlock, poseLink: DISH_LINK })
  const addMast = () =>
    put('satMast', still(foot.clone().addScaledVector(up, 0.06), aimY(up)), [0.24, 0.12, 0.24], 5, dishBlock)

  // --- Body -------------------------------------------------------------------
  const deckScale: Vec3 = [2 * (hx + lip), deckT, 2 * (hz + lip)]
  const addDeck = (sign: 1 | -1) =>
    put('satDeck', still(v3(0, sign * (hy + deckT / 2), 0)), deckScale, 1, {
      escape: sign > 0 ? Y : Y.clone().negate(), cohort: sign > 0 ? TOP_BLOCK : BOTTOM_BLOCK,
    })
  const bottom = -top
  const down = Y.clone().negate()
  const bottomBlock: Partial<PartSpec> = { escape: down, cohort: BOTTOM_BLOCK }
  const topBlock: Partial<PartSpec> = { escape: Y, cohort: TOP_BLOCK }

  const adapterD = 0.62 * Math.min(hx, hz)
  const addAdapter = () =>
    put('flange', still(v3(0, bottom - 0.06 * adapterD, 0), turn(X, Math.PI)), [adapterD, adapterD, adapterD], 0, {
      ...bottomBlock, spin: { axis: Y, rate: 0.4, group: 0 },
    })

  // Thruster cluster: one gimbal command tilts every nozzle about its mount.
  const tilts = [new THREE.Quaternion(), turn(X, gimbal), turn(Z, gimbal), turn(X.clone().add(Z).normalize(), -gimbal)]
  const addThruster = (sx: number, sz: number) => {
    const mount = v3(sx * 0.68 * hx, bottom, sz * 0.68 * hz)
    const poses = tilts.map((q) => ({ position: mount.clone().add(v3(0, -0.4 * thrusterS, 0).applyQuaternion(q)), quaternion: q.clone() }))
    put('satThruster', poses, [thrusterS, thrusterS, thrusterS], 0, { ...bottomBlock, poseLink: THRUSTER_LINK })
  }

  // Radiator hangs from a hinge under the top deck and swings out off its face.
  const addRadiator = (face: Face) => {
    const f = NORMAL[face]
    // Clear of the bus's raised facets (0.025 of the side's width).
    const hinge = f.clone().multiplyScalar(depthOf(face) * 1.05 + 0.035).addScaledVector(Y, 0.85 * hy)
    const poses = radOpen.map((th) => {
      const d = Y.clone().multiplyScalar(-Math.cos(th)).addScaledVector(f, Math.sin(th))
      const n = Y.clone().multiplyScalar(Math.sin(th)).addScaledVector(f, Math.cos(th))
      return { position: hinge.clone().addScaledVector(d, radLen / 2), quaternion: basis(d, n) }
    })
    put('satRadiator', poses, [radLen, 1, 2 * acrossOf(face) * radWidth], 3, { escape: f })
  }

  const trackerCells: [number, number][] = trackerDiag ? [[1, 1], [-1, -1]] : [[1, -1], [-1, 1]]
  const addTracker = ([i, j]: [number, number]) => {
    const aim = Y.clone().multiplyScalar(Math.cos(25 * DEG)).addScaledVector(v3(i, 0, j).normalize(), Math.sin(25 * DEG))
    const base = v3(i * pitchX, top, j * pitchZ)
    put('satTracker', still(base.addScaledVector(aim, 0.4 * trackerS), aimY(aim)), [trackerS, trackerS, trackerS], 6, topBlock)
  }

  const addTank = (x: number, z: number) =>
    put('satTank', still(v3(x, bottom - tankL / 2 - 0.01, z)), [tankD, tankL, tankD], 0, bottomBlock)

  const reserved = new Set([footCell, ...trackerCells.map(([i, j]) => `${i}:${j}`)])
  const equipped = new Set<number>()
  // Turntables in 45 deg steps; a footprint's diagonal stays inside its cell.
  // The second tier is a smaller head turning on its own.
  const addEquipment = (c: number, tier: 0 | 1) => {
    const [i, j] = CELLS[c]
    if (reserved.has(`${i}:${j}`) || (tier === 1 && !equipped.has(c))) return
    const e = equipment[c]
    const size = tier === 0 ? 1 : 0.45
    const h = tier === 0 ? e.h : 0.05
    const at = v3(i * pitchX, top + (tier === 0 ? e.h / 2 : e.h + h / 2), j * pitchZ)
    const poses = POSES.map((k) => ({ position: at.clone(), quaternion: turn(Y, (e.phase + tier + k) * 45 * DEG) }))
    if (put('box', poses, [size * e.fx * pitchX, h, size * e.fz * pitchZ], 4 + ((c + tier) % 3), topBlock)) equipped.add(c)
  }

  // Magnetometer boom off the bottom deck's lip: three telescoping tubes and
  // the sensor head; the root tube is fixed, the rest slide along the axis.
  const magFace = free.find((f) => f !== dishFace)
  const addMagBoom = () => {
    if (!magFace || g.remaining() < 4) return
    const f = NORMAL[magFace]
    const dir = f.clone().multiplyScalar(Math.cos(30 * DEG)).addScaledVector(Y, -Math.sin(30 * DEG))
    const base = f.clone().multiplyScalar(depthOf(magFace) + lip).setY(bottom + deckT / 2)
    const extension = [1, 0.35, 0.65, 0.12]
    const along = (d: (e: number) => number) =>
      extension.map((e) => ({ position: base.clone().addScaledVector(dir, d(e)), quaternion: aimY(dir) }))
    const block: Partial<PartSpec> = { escape: dir, cohort: MAG_LINK }
    put('satBoom', along(() => magL / 2).slice(0, 1), [0.07, magL, 0.07], 5, block)
    put('satBoom', along((e) => 0.85 * magL * e + magL / 2), [0.055, magL, 0.055], 5, { ...block, poseLink: MAG_LINK })
    put('satBoom', along((e) => 1.7 * magL * e + magL / 2), [0.04, magL, 0.04], 6, { ...block, poseLink: MAG_LINK })
    put('satMast', along((e) => 1.7 * magL * e + magL + 0.05), [0.12, 0.1, 0.12], 6, { ...block, poseLink: MAG_LINK })
  }

  // Louvred vents low on the free faces, under the radiator's swing — except
  // on the dish face, where the boom's foot takes the low spot.
  const addVents = (face: Face) => {
    const f = NORMAL[face]
    const t = new THREE.Vector3().crossVectors(Y, f)
    const ys = face === dishFace ? [0.55 * hy] : [-0.55 * hy]
    for (const y of ys) {
      for (const side of [1, -1]) {
        const at = f.clone().multiplyScalar(depthOf(face) * 1.05 + 0.09 * ventS)
          .addScaledVector(t, side * 0.62 * acrossOf(face)).addScaledVector(Y, y)
        put('vent', still(at, basis(t, Y)), [ventS, ventS, ventS], 1, { escape: f })
      }
    }
  }

  // Rivet rings on the deck lips: the filler that always fits, so every
  // budget lands exactly.
  const addBolts = () => {
    for (const inset of [0.06, 0.12, 0.18]) {
      for (const k of BOLT_ORDER) {
        for (const sign of [1, -1] as const) {
          for (const face of FACES) {
            if (g.full()) return
            const f = NORMAL[face]
            const t = new THREE.Vector3().crossVectors(Y, f)
            const along = ((k + 0.5) / 12 - 0.5) * 2 * 0.68 * (acrossOf(face) + lip)
            const at = f.clone().multiplyScalar(depthOf(face) + lip - inset).addScaledVector(t, along).setY(sign * top)
            const q = sign > 0 ? new THREE.Quaternion() : turn(X, Math.PI)
            put('bolt', still(at, q), [0.24, 0.24, 0.24], 6, sign > 0 ? topBlock : bottomBlock)
          }
        }
      }
    }
  }

  // --- Assembly, most legible first ------------------------------------------
  put('satBus', still(v3(0, 0, 0)), [2 * hx, 2 * hy, 2 * hz], 1, { anchored: true })
  for (let wi = 0; wi < Math.min(2, wings.length); wi++) {
    addYoke(wings[wi])
    addPanel(wi, 0, rowOrder[0])
  }
  addDeck(1)
  addBoom()
  addDish()
  addDeck(-1)
  for (let wi = 0; wi < Math.min(2, wings.length); wi++) addPanel(wi, 1, rowOrder[0])
  addClevis()
  addAdapter()
  for (let wi = 2; wi < wings.length; wi++) {
    addYoke(wings[wi])
    addPanel(wi, 0, rowOrder[0])
    addPanel(wi, 1, rowOrder[0])
  }
  if (g.remaining() >= 4) for (const [sx, sz] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) addThruster(sx, sz)
  for (const r of rowOrder) {
    for (let i = 0; i < length; i++) for (let wi = 0; wi < wings.length; wi++) addPanel(wi, i, r)
  }
  for (const face of radiatorFaces) addRadiator(face)
  for (const cell of trackerCells) addTracker(cell)
  addMast()
  // Tanks in opposed pairs: a lone tank would read as unbalanced.
  for (const [x, z] of [[0.66 * hx, 0], [0, 0.66 * hz]]) {
    if (g.remaining() < 2) break
    addTank(x, z)
    addTank(-x, -z)
  }
  for (let c = 0; c < CELLS.length; c++) addEquipment(c, 0)
  addMagBoom()
  for (const face of free) addVents(face)
  for (let c = 0; c < CELLS.length; c++) addEquipment(c, 1)
  addBolts()
  return g.root
}
