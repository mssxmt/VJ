// Accelerator grammar: a collider ring as heavy plant. A ring of C-yoke
// dipoles (gaps open outward) with split quadrupoles threaded on the beam
// pipe between them; an interaction region carrying an onion detector; an
// RF straight of cavities under klystrons; at large budgets a tilted booster
// ring below, feeding the main ring through a transfer line. The plant is
// static — only the beam bunches circulate, one spin group per ring, the
// booster counter-rotating. Every convulsion is a move the hardware could
// make: dipoles slide off the beam through their open gap and only then lift
// on their jacks, quadrupole halves part about the pipe, the detector opens
// as one assembly (endcap halves part, barrel sectors slide straight out),
// klystrons rise and turn, bunches jump along their own orbit (and never
// scatter: an escape fixed per part points off the orbit in every pose but
// the first).
//
// Ring frame (before the tilt): the main ring lies in XZ round the origin,
// normal +Y, the detector at azimuth 0 (+X); bands climb round the ring
// from the detector so the spectrum runs round it.
import * as THREE from 'three'
import { createRng, pick } from '../../lib/random'
import type { MachineConfig, MachinePart, PartType } from '../generate'
import { Grammar, aimY, basis, clampBand, type PartSpec, type Placement, type Vec3 } from '../grammarKit'
import { DIPOLE_HALF_LENGTH, QUAD_HALF_WIDTH } from './acceleratorParts'

const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)
const TAU = Math.PI * 2

/** Main-ring dipole: along the beam, along the ring normal, radial. */
const DIPOLE: Vec3 = [0.52, 0.36, 0.42]
/** A dipole slides toward the ring centre until the beam line has left its
 *  open gap, and only then lifts on its jacks: lifting with the beam still
 *  in the gap would drive the lower pole into it. */
export const RETRACT = 0.34
export const LIFT = 0.12
const BOOSTER_DIPOLE: Vec3 = [0.3, 0.22, 0.26]
const BOOSTER_RETRACT = 0.2
const BOOSTER_LIFT = 0.08
const BOOSTER_RADIUS = 0.95
const BOOSTER_DROP = 0.5
const STAND: Vec3 = [0.4, 0.24, 0.72]
/** Stand centre, radially from the beam line: its rail bed reaches in to
 *  where a retracted dipole rests. */
const STAND_W = -0.19
const QUAD: Vec3 = [0.2, 0.32, 0.32]
const DIPOLE_PROUD = (DIPOLE_HALF_LENGTH - 0.5) * DIPOLE[0]
const QUAD_REACH = QUAD_HALF_WIDTH * QUAD[2]
const TRANSFER_QUAD: Vec3 = [0.16, 0.24, 0.24]
/** Quadrupole halves part symmetrically about the beam pipe. */
const QUAD_SPLIT = [0, 0.05, 0.12] as const
const PIPE_R = 0.026
const CAVITY: Vec3 = [0.3, 0.46, 0.3]
const KLYSTRON: Vec3 = [0.24, 0.4, 0.22]
const KLYSTRON_RISE = 0.1
const MAIN_BUNCH: Vec3 = [0.09, 0.16, 0.09]
const BOOSTER_BUNCH: Vec3 = [0.07, 0.13, 0.07]
/** Ring length per vertex: a dipole plus a quadrupole straight. */
const CELL = 0.92
const MIN_RADIUS = 1.5

// Detector round the interaction point.
export const BARREL_HALF = 0.36
const SECTOR_R = 0.58
const MUON: Vec3 = [0.06, 0.66, 0.4]
const ENDCAP_R = 0.68
const ENDCAP_T = 0.11
const ENDCAP_S = BARREL_HALF + 0.02 + ENDCAP_T / 2
/** The interaction-region straight ends just past the endcaps; the final-
 *  focus quadrupoles sit on the straights beyond. A longer straight carrying
 *  them strays further from the bunches' circle (its sagitta grows with the
 *  square of its length), and the bunches would float off the pipe. */
const IP_HALF = ENDCAP_S + ENDCAP_T / 2 + 0.06
const IP_GAP = 0.37
export const SECTOR_OPEN = [0, 0.06, 0.18] as const
export const ENDCAP_OPEN = [0, 0.14, 0.3] as const

/** Tracker, interaction-region pipe, 8 barrel sectors and the straight
 *  beyond; the 4 endcap halves close it when the budget allows. */
const BARREL_COST = 11
/** Fewest dipoles a ring carries next to its detector. */
const MIN_RING = 4
const ENDCAP_COST = 4
/** Joint flange, 2 cavities, 2 klystrons, the joint's straight. */
const RF_COST = 6
/** 6 dipoles, 6 pipes, 2 bunches; transfer pipe, its quadrupole pair, the
 *  injection flange and the joint's straight. */
const BOOSTER_COST = 19

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const turn = (axis: THREE.Vector3, a: number) => new THREE.Quaternion().setFromAxisAngle(axis, a)
const place = (position: THREE.Vector3, quaternion = new THREE.Quaternion()): Placement => ({ position, quaternion })

interface Piece { type: PartType; scale: Vec3; at: Placement[] }

/** A ring round `center` with normal n. e2 = e1 × n, so the tangent at
 *  azimuth a is out(a) × n and basis(tangent, n) puts local +Z inward. */
interface Ring { center: THREE.Vector3; n: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3 }
const ringOf = (center: THREE.Vector3, n: THREE.Vector3, e1: THREE.Vector3): Ring => ({ center, n, e1, e2: e1.clone().cross(n) })
const outOf = (r: Ring, a: number) => r.e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(r.e2, Math.sin(a))
const tangentOf = (r: Ring, a: number) => r.e1.clone().multiplyScalar(-Math.sin(a)).addScaledVector(r.e2, Math.cos(a))
const pointOf = (r: Ring, a: number, radius: number) => r.center.clone().addScaledVector(outOf(r, a), radius)

/** Bunch orbit radius for a ring of dipoles (length `len`, centres at
 *  `radius`, one per `cellA`): midway between the ends and the middle of
 *  the visible pipe straights between dipole faces, so the circle strays
 *  least from the beam line (inside a dipole it is hidden). */
function orbitRadius(radius: number, len: number, cellA: number): number {
  const faceR = Math.hypot(radius, len / 2)
  const straightHalf = cellA / 2 - Math.atan(len / 2 / radius)
  return (faceR * (1 + Math.cos(straightHalf))) / 2
}

/** A dipole on a ring: its frame in every pose (home, slid off the beam,
 *  slid off and lifted). */
interface Magnet { a: number; out: THREE.Vector3; t: THREE.Vector3; n: THREE.Vector3; frames: Placement[] }

function magnetAt(r: Ring, a: number, radius: number, retract: number, lift: number): Magnet {
  const out = outOf(r, a)
  const t = tangentOf(r, a)
  const q = basis(t, r.n)
  const c = pointOf(r, a, radius)
  const off = out.clone().multiplyScalar(-retract)
  const moves = [v(0, 0, 0), off, off.clone().addScaledVector(r.n, lift)]
  return { a, out, t, n: r.n, frames: moves.map((m) => place(c.clone().add(m), q)) }
}

/** A rigid piece riding a magnet, at an offset in the magnet's frame. */
function carried(m: Magnet, type: PartType, scale: Vec3, local: THREE.Vector3): Piece {
  return {
    type,
    scale,
    at: m.frames.map((f) => place(local.clone().applyQuaternion(f.quaternion).add(f.position), f.quaternion.clone())),
  }
}

/** The junction box that takes up the budget's last few parts, one on a
 *  dipole's top. */
const RIDER = { type: 'box' as PartType, scale: [0.14, 0.08, 0.1] as Vec3, at: v(-0.02, DIPOLE[1] / 2 + 0.04, 0.07) }

function pipe(from: THREE.Vector3, to: THREE.Vector3): Piece {
  const d = to.clone().sub(from)
  return { type: 'pipe', scale: [2 * PIPE_R, d.length(), 2 * PIPE_R], at: [place(from.clone().add(to).multiplyScalar(0.5), aimY(d))] }
}

interface Station { kind: 'ip' | 'dipole' | 'rf' | 'inject'; a: number; entry: THREE.Vector3; exit: THREE.Vector3; magnet?: Magnet }
interface Straight {
  mid: THREE.Vector3; dir: THREE.Vector3; length: number; a: number; from: THREE.Vector3; to: THREE.Vector3; rf: boolean
  /** The dipoles at its two ends, where there are any. */
  ends: Magnet[]
}

export function generateAccelerator(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  const R = g.remaining()
  let left = R
  const take = (n: number) => {
    if (n > left) return false
    left -= n
    return true
  }

  // Tilted well off the horizontal: from the low camera a flat ring is a line.
  g.frame
    .copy(turn(Y, Math.floor(rng() * 12) * (TAU / 12)))
    .multiply(turn(X, pick(rng, [-1, 1]) * pick(rng, [2, 3, 3, 4]) * (Math.PI / 12)))
    .multiply(turn(Z, pick(rng, [-1, 0, 0, 1]) * (Math.PI / 12)))

  // The ring's character comes from a stream of its own, drawn in fixed
  // counts before anything the budget sizes: g.add() consumes the shared
  // stream, so drawn there the booster tilted differently in each role.
  const look = createRng(Math.floor(rng() * 0x100000000))
  const rfLate = look() < 0.5
  const boosterTilt = pick(look, [-2, -1, 1, 2]) * (Math.PI / 12)

  // --- Plan: budget in priority order ----------------------------------------
  // The detector is the ring's identity, so from an Outro's budget up it is
  // reserved before the dipoles are counted, and it outranks the stands:
  // at 25 parts both no longer fit, and a ring without its detector read as
  // a different machine. The jacks ride the stands, so a stand-less ring
  // shows no hanging rods; past that budget the whole ring stands.
  const wantsIP = R >= BARREL_COST + 2 + 2 * MIN_RING
  const dipoleCount = Math.min(
    left, 14, Math.max(3, Math.round(4 + R * 0.085)), wantsIP ? Math.floor((R - BARREL_COST - 2) / 2) : Infinity,
  )
  take(dipoleCount)
  const piped = take(dipoleCount)
  const ip = wantsIP && piped && take(BARREL_COST)
  const stands = piped && take(dipoleCount)
  const bunchCount = Math.min(left, left >= 30 ? 6 : left >= 12 ? 4 : 2)
  take(bunchCount)
  const endcaps = ip && take(ENDCAP_COST)
  const rf = R >= 55 && dipoleCount >= 8 && stands && take(RF_COST)
  const booster = R >= 95 && dipoleCount >= 10 && stands && take(BOOSTER_COST)
  const muon = endcaps && take(8)
  const V = dipoleCount + (rf ? 1 : 0) + (booster ? 1 : 0)

  const ipSpan = ip ? 2 * (IP_HALF + IP_GAP) : 0
  const rho = Math.max(MIN_RADIUS, (V * CELL + ipSpan) / TAU)
  const phiIP = ip ? (IP_HALF + IP_GAP) / rho : 0
  const cellA = (TAU - 2 * phiIP) / V
  const rhoB = orbitRadius(rho, DIPOLE[0], cellA)
  const main = ringOf(v(0, 0, 0), Y.clone(), X.clone())
  const band = (a: number) => clampBand(((((a % TAU) + TAU) % TAU) / TAU) * 7)
  const vertexA = (k: number) => phiIP + (k + 0.5) * cellA
  const kInject = booster ? Math.floor(V / 2) : -1
  const kRF = rf ? Math.round(((rfLate ? 3 : 1) * V) / 4) : -1

  const stations: Station[] = []
  const ipCentre = pointOf(main, 0, rhoB - IP_HALF ** 2 / (4 * rhoB))
  const ipAxis = tangentOf(main, 0)
  if (ip) {
    stations.push({
      kind: 'ip', a: 0,
      entry: ipCentre.clone().addScaledVector(ipAxis, -IP_HALF),
      exit: ipCentre.clone().addScaledVector(ipAxis, IP_HALF),
    })
  }
  for (let k = 0; k < V; k++) {
    const a = vertexA(k)
    if (k === kInject || k === kRF) {
      const c = pointOf(main, a, rho)
      stations.push({ kind: k === kInject ? 'inject' : 'rf', a, entry: c, exit: c.clone() })
      continue
    }
    const m = magnetAt(main, a, rho, RETRACT, LIFT)
    const c = m.frames[0].position
    stations.push({
      kind: 'dipole', a, magnet: m,
      entry: c.clone().addScaledVector(m.t, -DIPOLE[0] / 2),
      exit: c.clone().addScaledVector(m.t, DIPOLE[0] / 2),
    })
  }
  const straights: Straight[] = piped
    ? stations.map((s, i) => {
      const next = stations[(i + 1) % stations.length]
      const d = next.entry.clone().sub(s.exit)
      const mid = s.exit.clone().add(next.entry).multiplyScalar(0.5)
      return {
        mid, dir: d.clone().normalize(), length: d.length(), a: Math.atan2(mid.z, mid.x),
        from: s.exit, to: next.entry, rf: s.kind === 'rf' || next.kind === 'rf',
        ends: [s.magnet, next.magnet].filter((m): m is Magnet => m !== undefined),
      }
    })
    : []

  // RF cavities sit on the two straights either side of the RF joint; a
  // straight too short for one hands its budget on.
  const cavities = straights.filter((s) => s.rf && s.length >= CAVITY[1] + 0.12)
  if (rf) left += 2 * (2 - cavities.length)

  // Quadrupoles: the final-focus pair either side of the detector first,
  // then every other straight, then the rest. A quadrupole needs room at
  // each end for the dipole's proud coil saddles, and more where the
  // straight meets the dipole at an angle (the corner closes on the face).
  const room = (s: Straight) =>
    Math.max(0.01, ...s.ends.map((m) => {
      const cos = Math.abs(s.dir.dot(m.t))
      return DIPOLE_PROUD / cos + (QUAD_REACH * Math.sqrt(1 - cos * cos)) / cos
    }))
  const fits = (s: Straight) => !s.rf && s.length >= QUAD[0] + 2 * room(s) + 0.01
  const focus = ip && straights.length > 0 ? [straights[0], straights[straights.length - 1]].filter(fits) : []
  const lattice = straights.filter((s) => fits(s) && !focus.includes(s))
  const quads: Straight[] = []
  for (const s of [...focus, ...lattice.filter((_, i) => i % 2 === 0), ...lattice.filter((_, i) => i % 2 === 1)]) {
    if (take(2)) quads.push(s)
  }
  const magnets = stations.flatMap((s) => (s.magnet ? [s.magnet] : []))
  const riders = magnets.map(() => 0)
  for (let i = 0; left > 0; i++, left--) riders[i % riders.length]++

  // --- Emit ------------------------------------------------------------------
  let cohorts = 0
  let links = 0
  const emit = (
    pieces: Piece[],
    o: { band: number; escape?: THREE.Vector3; anchored?: boolean; spin?: PartSpec['spin']; cohort?: number; link?: number },
  ) => {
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
        poseLink: o.link,
      })
    }
  }
  const fixed = (piece: Piece, b: number) => emit([piece], { band: b, anchored: true })
  /** Split quadrupole on a straight: one assembly, halves parting along ±up. */
  const quadPair = (mid: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3, size: Vec3, b: number) => {
    const link = links++
    for (const s of [1, -1]) {
      const u = up.clone().multiplyScalar(s)
      const q = basis(dir, u)
      emit([{ type: 'accQuadHalf', scale: size, at: QUAD_SPLIT.map((k) => place(mid.clone().addScaledVector(u, k), q)) }], {
        band: b, escape: u, link,
      })
    }
  }

  // Ring dipoles, each a rigid block with its riders; the escape is the
  // retract direction, so a breathing magnet also slides off the beam.
  magnets.forEach((m, i) => {
    const pieces: Piece[] = [{ type: 'accDipole', scale: DIPOLE, at: m.frames }]
    for (let j = 0; j < riders[i]; j++) pieces.push(carried(m, RIDER.type, RIDER.scale, RIDER.at))
    emit(pieces, { band: band(m.a), escape: m.out.clone().negate(), cohort: cohorts++, link: pieces.length > 1 ? links++ : undefined })
  })
  for (const s of straights) fixed(pipe(s.from, s.to), band(s.a))
  for (const s of quads) quadPair(s.mid, s.dir, Y, QUAD, band(s.a))
  for (const s of stations) {
    if (s.kind === 'rf' || s.kind === 'inject') fixed({ type: 'flange', scale: [0.15, 0.3, 0.15], at: [place(s.exit, aimY(tangentOf(main, s.a)))] }, band(s.a))
  }
  for (const m of stands ? magnets : []) {
    const home = m.frames[0]
    const at = home.position.clone().addScaledVector(m.out, STAND_W).addScaledVector(m.n, -(DIPOLE[1] + STAND[1]) / 2)
    fixed({ type: 'accStand', scale: STAND, at: [place(at, home.quaternion.clone())] }, band(m.a))
  }

  // RF straight: cavities on the beam, klystrons over them that rise off
  // their waveguides and turn.
  for (const s of rf ? cavities : []) {
    fixed({ type: 'accCavity', scale: CAVITY, at: [place(s.mid, basis(Y, s.dir))] }, band(s.a))
    const home = place(s.mid.clone().addScaledVector(Y, CAVITY[0] / 2 + KLYSTRON[1]), basis(s.dir, Y))
    const risen = home.position.clone().addScaledVector(Y, KLYSTRON_RISE)
    emit([{ type: 'accKlystron', scale: KLYSTRON, at: [home, place(risen, home.quaternion.clone()), place(risen.clone(), turn(Y, Math.PI / 2).multiply(home.quaternion))] }], {
      band: band(s.a), escape: Y.clone(),
    })
  }

  // Detector: tracker and beam pipe fixed; sectors (with their muon plates)
  // and endcap halves open together as one assembly.
  if (ip) {
    const out = outOf(main, 0)
    fixed({ type: 'accTracker', scale: [0.38, 2 * BARREL_HALF, 0.38], at: [place(ipCentre, basis(out, ipAxis))] }, 0)
    fixed(pipe(stations[0].entry, stations[0].exit), 0)
    const detector = links++
    for (let k = 0; k < 8; k++) {
      const b = out.clone().multiplyScalar(Math.cos((k * Math.PI) / 4)).addScaledVector(Y, Math.sin((k * Math.PI) / 4))
      const q = basis(b, ipAxis)
      const pieces: Piece[] = [{
        type: 'accSector', scale: [SECTOR_R, 2 * BARREL_HALF, SECTOR_R],
        at: SECTOR_OPEN.map((o) => place(ipCentre.clone().addScaledVector(b, o), q.clone())),
      }]
      if (muon) {
        pieces.push({
          type: 'accMuon', scale: MUON,
          at: SECTOR_OPEN.map((o) => place(ipCentre.clone().addScaledVector(b, SECTOR_R + 0.005 + MUON[0] / 2 + o), q.clone())),
        })
      }
      emit(pieces, { band: 0, escape: b, cohort: cohorts++, link: detector })
    }
    for (const side of endcaps ? [-1, 1] : []) {
      for (const h of [Y.clone(), Y.clone().negate()]) {
        const q = basis(h, ipAxis)
        const at = ENDCAP_OPEN.map((o) => place(ipCentre.clone().addScaledVector(ipAxis, side * ENDCAP_S).addScaledVector(h, o), q.clone()))
        emit([{ type: 'accEndcap', scale: [ENDCAP_R, ENDCAP_T, ENDCAP_R], at }], { band: 1, escape: h, link: detector })
      }
    }
  }

  // Bunches circulate; a convulsion makes one jump along its own orbit.
  const spinMain = { axis: Y.clone(), rate: 1.1, group: 0 }
  for (let j = 0; j < bunchCount; j++) {
    const a0 = 0.15 + (j * TAU) / bunchCount
    const at = [0, 1, 2].map((k) => {
      const a = a0 + (k * TAU) / (3 * bunchCount)
      return place(pointOf(main, a, rhoB), aimY(tangentOf(main, a)))
    })
    emit([{ type: 'accBunch', scale: MAIN_BUNCH, at }], { band: 6, anchored: true, spin: spinMain })
  }

  // Booster: tilted about the injection azimuth and dropped along its own
  // normal, so its first vertex faces the injection joint and its bunches'
  // spin axis (through the origin) carries them round its centre.
  if (booster) {
    const aInj = vertexA(kInject)
    const hinge = outOf(main, aInj)
    const nB = Y.clone().applyQuaternion(turn(hinge, boosterTilt))
    const ringB = ringOf(nB.clone().multiplyScalar(-BOOSTER_DROP), nB, hinge.clone())
    const bm = Array.from({ length: 6 }, (_, k) => magnetAt(ringB, (k * TAU) / 6, BOOSTER_RADIUS, BOOSTER_RETRACT, BOOSTER_LIFT))
    for (const m of bm) emit([{ type: 'accDipole', scale: BOOSTER_DIPOLE, at: m.frames }], { band: 5, escape: m.out.clone().negate() })
    bm.forEach((m, k) => {
      const next = bm[(k + 1) % bm.length]
      const from = m.frames[0].position.clone().addScaledVector(m.t, BOOSTER_DIPOLE[0] / 2)
      fixed(pipe(from, next.frames[0].position.clone().addScaledVector(next.t, -BOOSTER_DIPOLE[0] / 2)), 5)
    })
    const rb = orbitRadius(BOOSTER_RADIUS, BOOSTER_DIPOLE[0], TAU / 6)
    const spinBooster = { axis: nB.clone(), rate: -1.5, group: 1 }
    for (let j = 0; j < 2; j++) {
      const a0 = TAU / 12 + j * Math.PI
      const at = [0, 1, 2].map((k) => {
        const a = a0 + (k * TAU) / 18
        return place(pointOf(ringB, a, rb), aimY(tangentOf(ringB, a)))
      })
      emit([{ type: 'accBunch', scale: BOOSTER_BUNCH, at }], { band: 6, anchored: true, spin: spinBooster })
    }
    // Transfer line: out of the first booster dipole's open gap, up to the
    // injection joint.
    const from = pointOf(ringB, 0, BOOSTER_RADIUS + BOOSTER_DIPOLE[2] / 2 + 0.04)
    const to = pointOf(main, aInj, rho)
    fixed(pipe(from, to), 5)
    const dir = to.clone().sub(from).normalize()
    quadPair(from.clone().add(to).multiplyScalar(0.5), dir, Y.clone().addScaledVector(dir, -dir.y).normalize(), TRANSFER_QUAD, 5)
  }

  return g.root
}
