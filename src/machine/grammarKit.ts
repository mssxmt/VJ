// Shared construction kit for the grammars: the Grammar part builder (budget,
// tilt frame, convulsion poses, cohorts, pose links) and the small placement
// helpers every grammar uses. Each grammar lives in its own module and builds
// on this; patternGenerators.ts only dispatches.
import * as THREE from 'three'
import { createRng, hashString, range } from '../lib/random'
import { BAND_COUNT } from '../audio/bands'
import type { MachineConfig, MachinePart, PartType } from './generate'

export type Vec3 = [number, number, number]

export interface Placement {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
}

export interface PartSpec extends Placement {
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

export const Y = new THREE.Vector3(0, 1, 0)
export const AXES = [new THREE.Vector3(1, 0, 0), Y, new THREE.Vector3(0, 0, 1)] as const
const _euler = new THREE.Euler()

/** The 9 non-identity quarter-turn rotations about the principal axes. Applied
 *  to a part on a cubic grid they land it on the same grid. */
export const CUBE_TURNS: readonly THREE.Quaternion[] = AXES.flatMap((axis) =>
  [1, 2, 3].map((k) => new THREE.Quaternion().setFromAxisAngle(axis, (k * Math.PI) / 2)),
)

export function clampBand(b: number): number {
  return Math.min(BAND_COUNT - 1, Math.max(0, Math.floor(b)))
}

export function eulerOf(q: THREE.Quaternion): Vec3 {
  _euler.setFromQuaternion(q, 'XYZ')
  return [_euler.x, _euler.y, _euler.z]
}

export function randomUnit(rng: () => number): THREE.Vector3 {
  // Uniform on the sphere (Archimedes): z uniform, azimuth uniform.
  const z = rng() * 2 - 1
  const a = rng() * Math.PI * 2
  const r = Math.sqrt(1 - z * z)
  return new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a))
}

export function aimY(dir: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(Y, dir.clone().normalize())
}

/** n distinct picks (or fewer when the pool is smaller). */
export function pickDistinct<T>(rng: () => number, pool: readonly T[], n: number): T[] {
  const copy = pool.slice()
  const out: T[] = []
  while (out.length < n && copy.length > 0) out.push(copy.splice(Math.floor(rng() * copy.length), 1)[0])
  return out
}

/** Rigidly rotate a placement about the object origin. */
export function turned(p: Placement, r: THREE.Quaternion): Placement {
  return {
    position: p.position.clone().applyQuaternion(r),
    quaternion: r.clone().multiply(p.quaternion),
  }
}

export class Grammar {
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

/** Orientation whose local X and Y are the given (perpendicular) axes. */
export function basis(x: THREE.Vector3, y: THREE.Vector3): THREE.Quaternion {
  const xn = x.clone().sub(y.clone().multiplyScalar(x.dot(y))).normalize()
  const yn = y.clone().normalize()
  const z = new THREE.Vector3().crossVectors(xn, yn)
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xn, yn, z))
}
