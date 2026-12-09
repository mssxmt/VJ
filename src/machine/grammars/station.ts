// Station grammar: a space-station frame. A straight truss of open and
// enclosed bays carries everything: nodes and pressurised modules hang under
// it, radiator stacks and a robotic arm ride its top face, payload pallets
// its front face, a dish its back face, and rotary joints at both ends carry
// the solar wings. Every convulsion is a move the hardware could make:
// modules re-berth at node ports of their own, radiators and wings turn on
// their joints in 30° steps, the arm walks to another worksite and refolds,
// pallets swap sites, the dish re-aims. The truss and the node spine never
// move.
//
// Station frame (before the tilt): truss along X through the origin, top
// face +Y, front face +Z; the module stack hangs below (-Y).
import * as THREE from 'three'
import { createRng, pick, range } from '../../lib/random'
import type { MachineConfig, MachinePart, PartType } from '../generate'
import { Grammar, aimY, basis, clampBand, pickDistinct, type PartSpec, type Placement, type Vec3 } from '../grammarKit'

const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)
const STEP = Math.PI / 6

/** Truss half-height (bay section is 2 * HS square). */
const HS = 0.18
/** Node half-size: modules berth on its faces at this radius. */
const RN = 0.23
/** Module radius. Two modules on neighbouring faces of one node only clear
 *  each other while 2 * RM < RN * sqrt(2); RN * sqrt(2) = 0.325. */
const RM = 0.15
/** Spine tunnel radius (same bound against the modules beside it). */
const RT = 0.12
const NODE_Y = -(HS + RN)
/** Modules' antennas and side boxes reach this far past the hull. */
const RIDER_REACH = 0.16
/** Everything is laid out in design units and scaled once at the end, so
 *  the clearances above stay in one unit system. */
const SIZE = 1.25
const FRAME_LIMIT = 3.2 / SIZE

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const turn = (axis: THREE.Vector3, a: number) => new THREE.Quaternion().setFromAxisAngle(axis, a)
const place = (position: THREE.Vector3, quaternion = new THREE.Quaternion()): Placement => ({ position, quaternion })

interface Piece { type: PartType; scale: Vec3; at: Placement[] }

/** A rigid piece carried by its assembly's frames (one per pose). */
function carried(type: PartType, scale: Vec3, local: Placement, frames: readonly Placement[]): Piece {
  return {
    type,
    scale,
    at: frames.map((f) => ({
      position: local.position.clone().applyQuaternion(f.quaternion).add(f.position),
      quaternion: f.quaternion.clone().multiply(local.quaternion),
    })),
  }
}

/** A berthing port: node centre, outward direction, and the module's local
 *  X there (pointing down or sideways, never up into the truss). */
interface Port { node: THREE.Vector3; dir: THREE.Vector3; side: THREE.Vector3 }

interface Leaf { ports: Port[]; len: number; riders: number }

export function generateStation(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  const R = g.remaining()
  let left = R
  const take = (n: number) => {
    if (left < n) return false
    left -= n
    return true
  }

  // The truss runs roughly tangent to the ring of symmetry copies (copy i
  // stands out along its own +X): radial trusses would meet wing tip to
  // wing tip.
  g.frame
    .copy(turn(Y, Math.PI / 2 + pick(rng, [-2, -1, 0, 1, 2]) * (Math.PI / 12)))
    .multiply(turn(Z, pick(rng, [-1, 0, 0, 1]) * (Math.PI / 12)))
    .multiply(turn(X, pick(rng, [-1, 0, 1]) * (Math.PI / 12)))

  // The station's character comes from a stream of its own, drawn in fixed
  // counts before anything the budget sizes: g.add() and the budget-sized
  // picks below consume the shared stream, so drawn there the wings, skins
  // and radiators changed between the roles (budgets) of one world.
  const look = createRng(Math.floor(rng() * 0x100000000))
  const shuffled = <T,>(pool: readonly T[]) => pickDistinct(look, pool, pool.length)
  /** 30° step indices for a joint's poses: pose 0 first, then distinct
   *  others, none a half turn from another (a flat panel would look unmoved). */
  const turns = () => [0, ...shuffled([1, 2, 3, 4, 5])]
  const wingLen = range(look, 1.05, 1.35)
  const ends = [0, 1].map(() => ({ band: pick(look, [5, 6]), k0: Math.floor(look() * 6), turns: turns() }))
  const skins = Array.from({ length: 6 }, (_, m) => look() < (m === 0 ? 0.7 : 0.42))
  const moduleLens = Array.from({ length: 6 }, () => pick(look, [0.55, 0.7, 0.85]))
  const panelH = range(look, 0.3, 0.38)
  const radLooks = Array.from({ length: 3 }, () => ({
    yaw0: Math.floor(look() * 6) * STEP,
    fan: pick(look, [0, 1, -1, 2, -2]) * STEP,
    turns: turns(),
  }))
  const dishAims = shuffled([-2, -1, 0, 1, 2].flatMap((az) => [-1, 0, 1, 2].map((el) => [az * STEP, el * STEP] as const)))
  const armSeed = Math.floor(look() * 0x100000000)
  const radiatorPlan = { count: pick(look, [2, 3, 3]), panels: pick(look, [2, 3]) }
  const moduleBands = Array.from({ length: 6 }, () => pick(look, [0, 0, 1]))
  const armBand = pick(look, [3, 4])

  // --- Plan: budget in priority order ---------------------------------------
  let nb = Math.round(3 + R * 0.07)
  if (nb % 2 === 0) nb++
  nb = Math.min(11, nb, R)
  take(nb)
  const H = 1.25 + 0.06 * Math.max(nb, 3)
  const L = (2 * H) / nb
  const bayX = Array.from({ length: nb }, (_, i) => -H + (i + 0.5) * L)
  const band = (x: number) => clampBand(((x / (H + 0.5) + 1) / 2) * 7)

  const hasCore = take(1)
  const wings = take(4) ? 4 : take(2) ? 2 : 0
  const firstLeaf = hasCore && take(1)
  const drums = wings > 0 && take(2)
  let arm = R >= 30 && take(7)
  let spineUnits = 0
  for (const need of [30, 50, 90]) if (hasCore && R >= need && take(2)) spineUnits++

  // --- Spine: nodes and tunnels under the truss, yawed by a quantized angle
  const yaw = pick(rng, [0, 0, 1, -1, 2, -2]) * (Math.PI / 12)
  const run = v(Math.sin(yaw), 0, Math.cos(yaw))
  const across = v(Math.cos(yaw), 0, -Math.sin(yaw))
  const tunnel = range(rng, 0.38, 0.5)
  const pitch = 2 * RN + tunnel
  const first = rng() < 0.5 ? 1 : -1
  const depth = { [first]: 0, [-first]: 0 } as Record<number, number>
  for (let u = 0; u < spineUnits; u++) depth[u % 2 === 0 ? first : -first]++

  const nodes: { at: THREE.Vector3; ends: THREE.Vector3[] }[] = []
  if (hasCore) {
    const core = v(0, NODE_Y, 0)
    nodes.push({ at: core, ends: [1, -1].filter((s) => depth[s] === 0).map((s) => run.clone().multiplyScalar(s)) })
    for (const s of [1, -1]) {
      for (let k = 1; k <= depth[s]; k++) {
        nodes.push({
          at: core.clone().addScaledVector(run, s * k * pitch),
          ends: k === depth[s] ? [run.clone().multiplyScalar(s)] : [],
        })
      }
    }
  }
  const down = Y.clone().negate()
  const ports: Port[] = nodes.flatMap((n) => [
    { node: n.at, dir: across.clone(), side: down },
    { node: n.at, dir: across.clone().negate(), side: down },
    { node: n.at, dir: down, side: across },
    ...n.ends.map((dir) => ({ node: n.at, dir, side: down })),
  ])

  const wingWidth = 0.56
  const wingX = H + 0.36
  const wingInner = wings > 0 ? wingX - wingWidth / 2 : H + 0.3
  const fits = (p: Port, len: number) => {
    const inner = p.node.clone().addScaledVector(p.dir, RN)
    const outer = p.node.clone().addScaledVector(p.dir, RN + len + RIDER_REACH)
    return [inner, outer].every(
      (e) => e.y + RM < -HS - 0.03 && Math.abs(e.x) + RM + 0.08 < wingInner - 0.04 && e.length() + 0.12 < FRAME_LIMIT,
    )
  }

  // --- Modules: each owns 2-3 ports nobody else may use, so no two modules
  // can ever be convulsed onto the same berth.
  const leaves: Leaf[] = []
  if (firstLeaf) {
    const wanted = Math.max(1, Math.min(6, Math.round(R / 18)))
    let pool = pickDistinct(rng, ports.filter((p) => fits(p, 0.5)), ports.length)
    for (let i = 0; i < wanted; i++) {
      if (i > 0 && !take(1)) break
      const k = Math.min(3, Math.floor(pool.length / (wanted - i)))
      let len = moduleLens[i]
      let mine = pool.filter((p) => fits(p, len))
      if (mine.length < Math.max(2, k)) {
        len = 0.5
        mine = pool.filter((p) => fits(p, len))
      }
      mine = mine.slice(0, Math.max(2, k))
      if (mine.length < 2) {
        left++
        continue
      }
      pool = pool.filter((p) => !mine.includes(p))
      leaves.push({ ports: mine, len, riders: 0 })
    }
  }

  // --- Radiators and the arm's worksites share the top face: the arm works
  // in its own cross-section plane, so a worksite only has to stay clear of
  // every radiator's turning circle.
  const reach = H - 0.6
  const sites: number[] = []
  for (let k = -Math.floor(reach / (L / 2)); k * (L / 2) <= reach; k++) sites.push(k * (L / 2))
  const freeSites = (rads: number[]) => sites.filter((s) => rads.every((r) => Math.abs(s - r) >= 0.5))
  const radWanted = R < 25 ? 1 : R < 60 ? 2 : radiatorPlan.count
  const panelsEach = R < 25 ? 1 : R < 60 ? 2 : radiatorPlan.panels
  const radiators: { x: number; panels: number }[] = []
  for (const x of pickDistinct(rng, bayX.filter((b) => Math.abs(b) <= reach), nb)) {
    if (radiators.length >= radWanted) break
    if (radiators.some((r) => Math.abs(r.x - x) < 0.62)) continue
    if (arm && freeSites([...radiators.map((r) => r.x), x]).length < 3) continue
    const panels = Math.min(panelsEach, left - 1)
    if (panels < 1 || !take(1 + panels)) break
    radiators.push({ x, panels })
  }
  const armSites = pickDistinct(rng, freeSites(radiators.map((r) => r.x)), R >= 90 ? 4 : 3)
  if (arm && armSites.length < 2) {
    arm = false
    left += 7
  }

  // --- Pallets on the front face, each with sites of its own.
  const palletSites = pickDistinct(rng, bayX.filter((b) => Math.abs(b) <= H - 0.35), nb)
  const palletWanted = R < 30 ? 0 : R < 70 ? 2 : R < 100 ? 3 : 4
  const pallets: number[][] = []
  for (let i = 0; i < palletWanted && palletSites.length >= 2 && take(1); i++) {
    pallets.push(palletSites.splice(0, palletSites.length >= 3 * (palletWanted - i) ? 3 : 2))
  }

  const dishX = pickDistinct(rng, bayX.filter((b) => Math.abs(b) >= 0.4 && Math.abs(b) <= H - 0.5), 1)[0]
  const dish = R >= 40 && dishX !== undefined && take(2)

  for (let i = 0; left > 0 && i < leaves.length * 3; i++) {
    leaves[i % leaves.length].riders++
    left--
  }

  // --- Emit ------------------------------------------------------------------
  let cohorts = 0
  let links = 0
  const emit = (
    pieces: Piece[],
    o: { band: number; escape?: THREE.Vector3; anchored?: boolean; spin?: PartSpec['spin']; cohort?: number; link?: boolean },
  ) => {
    const poseLink = o.link && pieces.length > 1 ? links++ : undefined
    for (const p of pieces) {
      g.add(p.type, {
        position: p.at[0].position,
        quaternion: p.at[0].quaternion,
        scale: p.scale,
        band: o.band,
        alternates: p.at.length > 1 ? p.at.slice(1) : undefined,
        escape: o.escape,
        anchored: o.anchored,
        spin: o.spin,
        cohort: o.cohort,
        poseLink,
      })
    }
  }
  const fixed = (type: PartType, scale: Vec3, at: Placement, b: number) =>
    emit([{ type, scale, at: [at] }], { band: b, anchored: true })
  const poseCount = R >= 60 ? 4 : 3

  // Truss: open and enclosed bays, mirrored about the centre.
  const enclosed = Array.from({ length: Math.ceil(nb / 2) }, (_, m) =>
    m === (nb - 1) / 2 ? true : skins[m],
  )
  bayX.forEach((x, i) =>
    fixed(enclosed[Math.min(i, nb - 1 - i)] ? 'stnSegment' : 'stnTruss', [L, 2 * HS, 2 * HS], place(v(x, 0, 0)), band(x)),
  )

  if (hasCore) fixed('stnNode', [2 * RN, 2 * RN, 2 * RN], place(nodes[0].at, turn(Y, yaw)), 0)

  // Solar wings: one alpha joint (a single slow spin about the truss axis)
  // per end; each end's wing pair feathers about its masts.
  const spin = { axis: X.clone(), rate: 0.22, group: 0 }
  for (const [e, s] of [-1, 1].entries()) {
    const cohort = cohorts++
    const b = ends[e].band
    if (drums) {
      emit([{ type: 'stnJoint', scale: [0.4, 0.4, 0.4], at: [place(v(s * H, 0, 0), aimY(X.clone().multiplyScalar(s)))] }], {
        band: b, escape: v(s, 0, 0), spin, cohort,
      })
    }
    const masts = wings === 4 ? [Y, Y.clone().negate()] : wings === 2 ? [Y.clone().multiplyScalar(-s)] : []
    const { k0 } = ends[e]
    const ks = ends[e].turns.slice(0, poseCount)
    const pieces = masts.map((m) => {
      const base = m.y > 0 ? new THREE.Quaternion() : turn(X, Math.PI)
      return {
        type: 'stnWing' as const,
        scale: [wingWidth, wingLen, wingWidth] as Vec3,
        at: ks.map((k) => place(v(s * wingX, 0, 0), base.clone().multiply(turn(Y, (k0 + k) * STEP)))),
      }
    })
    emit(pieces, { band: b, escape: v(s, 0, 0), spin, cohort, link: true })
  }

  // Spine tunnels and nodes.
  for (const s of [1, -1]) {
    for (let k = 1; k <= depth[s]; k++) {
      const from = nodes[0].at.clone().addScaledVector(run, s * ((k - 1) * pitch + RN + tunnel / 2))
      fixed('stnModule', [2 * RT, tunnel, 2 * RT], place(from, aimY(run.clone().multiplyScalar(s))), 0)
      fixed('stnNode', [2 * RN, 2 * RN, 2 * RN], place(nodes[0].at.clone().addScaledVector(run, s * k * pitch), turn(Y, yaw)), 1)
    }
  }

  for (const [i, leaf] of leaves.entries()) {
    const frames = leaf.ports.map((p) => place(p.node.clone().addScaledVector(p.dir, RN), basis(p.side, p.dir)))
    const len = leaf.len
    const pieces: Piece[] = [carried('stnModule', [2 * RM, len, 2 * RM], place(v(0, len / 2, 0)), frames)]
    const riders: Piece[] = [
      carried('antenna', [0.06, 0.16, 0.06], place(v(0, len + 0.08, 0)), frames),
      carried('greeble', [0.4, 0.5, 0.2], place(v(0, len * 0.6, RM + 0.025)), frames),
      carried('vent', [0.12, 0.5, 0.6], place(v(RM + 0.036, len * 0.32, 0)), frames),
    ]
    pieces.push(...riders.slice(0, leaf.riders))
    const escape = leaf.ports.reduce((a, p) => a.add(p.dir), v(0, -1, 0)).normalize()
    emit(pieces, { band: moduleBands[i], escape, cohort: cohorts++, link: true })
  }

  // Radiators: a joint flange with a stack of panels, optionally fanned.
  const panelW = 0.5
  for (const [i, r] of radiators.entries()) {
    const { yaw0, fan } = radLooks[i]
    const frames = radLooks[i].turns.slice(0, poseCount).map((k) => place(v(r.x, HS + 0.024, 0), turn(Y, yaw0 + k * STEP)))
    const pieces = [carried('flange', [0.26, 0.4, 0.26], place(v(0, 0, 0)), frames)]
    for (let j = 0; j < r.panels; j++) {
      pieces.push(carried('stnRadiator', [panelW, panelH, panelW], place(v(0, 0.06 + panelH / 2 + j * (panelH + 0.03), 0), turn(Y, j * fan)), frames))
    }
    emit(pieces, { band: band(r.x), escape: Y.clone(), cohort: cohorts++, link: true })
  }

  // Arm: carriage on the top rails, shoulder, boom, elbow, forearm, wrist,
  // claw, folding in the truss's cross-section plane.
  if (arm) {
    const cs = 0.15
    const l1 = 0.5
    const l2 = 0.44
    const hc = 0.2
    const shoulderY = HS + hc + cs * 0.4
    const pose = (x: number, t1: number, t2: number): Placement[] => {
      const d1 = v(0, Math.cos(t1), Math.sin(t1))
      const d2 = v(0, Math.cos(t2), Math.sin(t2))
      const s = v(x, shoulderY, 0)
      const e = s.clone().addScaledVector(d1, cs * 0.9 + l1)
      const w = e.clone().addScaledVector(d2, cs * 0.9 + l2)
      return [
        place(v(x, HS + hc / 2, 0)),
        place(s, aimY(d1)),
        place(s.clone().addScaledVector(d1, cs * 0.45 + l1 / 2), aimY(d1)),
        place(e, aimY(d1.clone().add(d2))),
        place(e.clone().addScaledVector(d2, cs * 0.45 + l2 / 2), aimY(d2)),
        place(w, aimY(d2)),
        place(w.clone().addScaledVector(d2, cs * 0.45 + 0.03), aimY(d2)),
      ]
    }
    const configs: [number, number][] = []
    for (const a of [-4, -3, -2, -1, 0, 1, 2, 3, 4]) {
      for (const f of [-9, -8, -6, -4, -3, 3, 4, 6, 8, 9]) {
        const t1 = (a * Math.PI) / 12
        const t2 = t1 + (f * Math.PI) / 12
        const at = pose(0, t1, t2)
        const tip = at[6].position.clone().addScaledVector(v(0, Math.cos(t2), Math.sin(t2)), 0.14)
        if (at.slice(1).every((p) => p.position.y >= HS + 0.14) && tip.y >= HS + 0.1) configs.push([t1, t2])
      }
    }
    const chosen = pickDistinct(createRng(armSeed), configs, configs.length).slice(0, armSites.length)
    const poses = armSites.map((x, i) => pose(x, ...chosen[i % chosen.length]))
    const types: PartType[] = ['stnCarriage', 'clevis', 'piston', 'clevis', 'rod', 'clevis', 'claw']
    const scales: Vec3[] = [[0.3, hc, 2 * HS], [cs, cs, cs], [0.12, l1, 0.12], [cs, cs, cs], [0.08, l2, 0.08], [cs * 0.8, cs * 0.8, cs * 0.8], [0.2, 0.2, 0.2]]
    emit(types.map((type, i) => ({ type, scale: scales[i], at: poses.map((p) => p[i]) })), {
      band: armBand, escape: Y.clone(), cohort: cohorts++, link: true,
    })
  }

  for (const own of pallets) {
    const at = own.map((x, i) => place(v(x, 0, HS + 0.1), turn(Z, (i % 2) * Math.PI)))
    emit([{ type: 'stnPayload', scale: [0.32, 0.24, 0.2], at }], { band: band(own[0]), escape: Z.clone() })
  }

  if (dish) {
    fixed('pipe', [0.05, 0.2, 0.05], place(v(dishX, 0, -(HS + 0.1)), aimY(Z.clone().negate())), 5)
    const aims = dishAims.slice(0, poseCount).map(([az, el]) => aimY(v(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))))
    emit([{ type: 'stnDish', scale: [0.36, 0.36, 0.36], at: aims.map((q) => place(v(dishX, 0, -(HS + 0.26)), q)) }], {
      band: 5, escape: Z.clone().negate(),
    })
  }

  // --- Fill: equipment boxes on the back face, cable trays under the
  // truss, then bolt rows along its lower edges.
  const fill: [PartType, Vec3, Placement][] = []
  for (const x of [...bayX].sort((a, b) => Math.abs(a) - Math.abs(b))) {
    if (dish && Math.abs(x - dishX) < 0.45) continue
    for (const [i, dx] of [-L / 4, L / 4].entries()) {
      fill.push(i === 0
        ? ['box', [L * 0.4, 0.2, 0.08], place(v(x + dx, 0, -HS - 0.04))]
        : ['vent', [L * 0.6, 0.5, 0.45], place(v(x + dx, 0, -HS - 0.04))])
    }
  }
  bayX.forEach((x, i) => {
    if (Math.abs(x) > L / 2 + RN * 1.6) {
      fill.push(['pipe', [0.04, L * 0.94, 0.04], place(v(x, -HS - 0.022, i % 2 ? 0.07 : -0.07), aimY(X))])
    }
  })
  for (let j = 0; j < 4 * nb; j++) {
    for (const z of [-1, 1]) {
      fill.push(['bolt', [0.28, 0.28, 0.28], place(v(-H + ((j + 0.5) * L) / 4, -HS, z * HS), aimY(v(0, -1, z)))])
    }
  }
  for (const [type, scale, at] of fill.slice(0, left)) fixed(type, scale, at, band(at.position.x))
  while (!g.full()) fixed('greeble', [0.3, 0.3, 0.3], place(v(range(rng, -H, H), 0, -HS - 0.05)), 3)

  for (const p of g.root.children) {
    p.position = p.position.map((c) => c * SIZE) as Vec3
    p.scale = p.scale.map((c) => c * SIZE) as Vec3
    for (const pose of p.poses ?? []) pose.position = pose.position.map((c) => c * SIZE) as Vec3
  }
  return g.root
}
