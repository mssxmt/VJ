// Station part vocabulary (a space-station frame: truss backbone, node and
// module stack, radiators, solar wings, arm, pallets): geometries and render
// style. Unit-sized like the base vocabulary, so the grammar's scale is the
// world size. Type names carry the grammar's prefix: vocabularies merge into
// one table.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { lathe, sharpLathe } from '../geometryKit'
import { set, spec, type PatternStyle } from '../styleKit'

export type StationPartType =
  | 'stnTruss'
  | 'stnSegment'
  | 'stnNode'
  | 'stnModule'
  | 'stnWing'
  | 'stnJoint'
  | 'stnRadiator'
  | 'stnCarriage'
  | 'stnPayload'
  | 'stnDish'

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z)

const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!

/** Open truss bay (axis X, unit cube): four longerons, a frame at each end
 *  and one diagonal per face, alternating so neighbouring faces zigzag. */
const TRUSS_GEO = (() => {
  const e = 0.44
  const parts: THREE.BufferGeometry[] = []
  for (const y of [-e, e]) for (const z of [-e, e]) parts.push(box(1, 0.12, 0.12, 0, y, z))
  for (const x of [-0.46, 0.46]) {
    for (const z of [-e, e]) parts.push(box(0.08, 1, 0.12, x, 0, z))
    for (const y of [-e, e]) parts.push(box(0.08, 0.12, 1, x, y, 0))
  }
  const diag = Math.hypot(2 * e, 2 * e)
  parts.push(box(diag, 0.07, 0.07).rotateY(-Math.PI / 4).translate(0, e, 0))
  parts.push(box(diag, 0.07, 0.07).rotateY(Math.PI / 4).translate(0, -e, 0))
  parts.push(box(diag, 0.07, 0.07).rotateZ(-Math.PI / 4).translate(0, 0, e))
  parts.push(box(diag, 0.07, 0.07).rotateZ(Math.PI / 4).translate(0, 0, -e))
  return merge(parts)
})()

/** Enclosed truss bay: a skinned box framed by the same longerons, with two
 *  raised bulkhead bands, louvres on the side faces and a hatch on top. */
const SEGMENT_GEO = (() => {
  const e = 0.44
  const parts: THREE.BufferGeometry[] = [box(0.94, 0.84, 0.84)]
  for (const y of [-e, e]) for (const z of [-e, e]) parts.push(box(1, 0.12, 0.12, 0, y, z))
  for (const x of [-0.3, 0.3]) parts.push(box(0.07, 0.9, 0.9, x, 0, 0))
  for (const z of [-0.43, 0.43]) for (const y of [-0.18, 0, 0.18]) parts.push(box(0.4, 0.05, 0.06, 0, y, z))
  parts.push(box(0.36, 0.04, 0.5, 0, 0.43, 0))
  return merge(parts)
})()

/** Node: an octagonal hull along Z (the stack's run) with a berthing collar
 *  on all six faces; every port's mating face sits at radius 0.5. */
const NODE_GEO = (() => {
  const hull = new THREE.CylinderGeometry(0.4, 0.4, 0.8, 8).rotateY(Math.PI / 8).rotateX(Math.PI / 2)
  const parts: THREE.BufferGeometry[] = [hull]
  const collar = () => new THREE.CylinderGeometry(0.27, 0.3, 0.12, 12)
  parts.push(collar().translate(0, 0.44, 0), collar().rotateX(Math.PI).translate(0, -0.44, 0))
  parts.push(collar().rotateZ(-Math.PI / 2).translate(0.44, 0, 0), collar().rotateZ(Math.PI / 2).translate(-0.44, 0, 0))
  parts.push(collar().rotateX(Math.PI / 2).translate(0, 0, 0.44), collar().rotateX(-Math.PI / 2).translate(0, 0, -0.44))
  for (const z of [-0.3, 0.3]) parts.push(box(0.86, 0.86, 0.06, 0, 0, z))
  return merge(parts)
})()

/** Pressurised module along Y: berthing ring at -Y (the end that docks),
 *  panel-line steps along the barrel, end cone and hatch at +Y, and a pair
 *  of trunnion pins. */
const MODULE_GEO = (() => {
  const hull = sharpLathe(
    [[0, -0.5], [0.3, -0.5], [0.3, -0.46], [0.38, -0.46], [0.38, -0.41], [0.5, -0.36], [0.5, -0.16], [0.46, -0.16],
      [0.46, -0.11], [0.5, -0.11], [0.5, 0.18], [0.46, 0.18], [0.46, 0.23], [0.5, 0.23], [0.5, 0.36], [0.36, 0.45],
      [0.24, 0.45], [0.24, 0.5], [0, 0.5]],
    14,
  )
  return merge([hull, box(0.14, 0.3, 0.16, 0.52, 0.02, 0), box(0.14, 0.3, 0.16, -0.52, 0.02, 0)])
})()

/** Solar wing rooted at the origin, mast along +Y: a gimbal block, then two
 *  segmented blankets either side of the mast, braced at root and tip. */
const WING_GEO = (() => {
  const parts: THREE.BufferGeometry[] = [box(0.08, 1, 0.1, 0, 0.5, 0), box(0.24, 0.18, 0.24, 0, 0.09, 0)]
  const cells = 5
  const y0 = 0.22
  const cell = (1 - y0) / cells
  for (let i = 0; i < cells; i++) {
    for (const side of [-1, 1]) parts.push(box(0.42, cell - 0.018, 0.025, side * 0.28, y0 + (i + 0.5) * cell, 0))
  }
  parts.push(box(1, 0.03, 0.06, 0, y0 - 0.01, 0), box(1, 0.03, 0.06, 0, 0.995, 0))
  return merge(parts)
})()

/** Rotary joint along +Y from its base: a bearing drum with four blocks
 *  (they show the turn), then an axle and a hub plate. */
const JOINT_GEO = (() => {
  const drum = sharpLathe(
    [[0, 0], [0.5, 0], [0.5, 0.08], [0.44, 0.08], [0.44, 0.32], [0.5, 0.32], [0.5, 0.4], [0.18, 0.4], [0.18, 0.88],
      [0.34, 0.88], [0.34, 1], [0, 1]],
    16,
  )
  const parts: THREE.BufferGeometry[] = [drum]
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2
    parts.push(box(0.16, 0.2, 0.16, Math.cos(a) * 0.5, 0.2, Math.sin(a) * 0.5))
  }
  return merge(parts)
})()

/** Radiator panel in local XY: a plate with a ribbed frame round a joint
 *  column that runs a little past both edges, so stacked panels join up. */
const RADIATOR_GEO = (() => {
  const parts: THREE.BufferGeometry[] = [box(1, 1, 0.05)]
  parts.push(box(1, 0.06, 0.12, 0, 0.47, 0), box(1, 0.06, 0.12, 0, -0.47, 0))
  parts.push(box(0.06, 1, 0.12, 0.47, 0, 0), box(0.06, 1, 0.12, -0.47, 0, 0))
  for (const x of [-0.32, -0.18, 0.18, 0.32]) parts.push(box(0.025, 0.9, 0.09, x, 0, 0))
  parts.push(box(0.14, 1.12, 0.24))
  return merge(parts)
})()

/** Arm base that rides the truss: a block clamped to both top rails, with
 *  a turret on top. */
const CARRIAGE_GEO = merge([
  box(1, 0.5, 0.86, 0, -0.2, 0),
  box(1.1, 0.22, 0.14, 0, -0.4, 0.5),
  box(1.1, 0.22, 0.14, 0, -0.4, -0.5),
  new THREE.CylinderGeometry(0.32, 0.36, 0.45, 8).translate(0, 0.27, 0),
  box(0.3, 0.18, 0.6, 0.38, 0.12, 0),
])

/** Payload pallet against a face (local -Z): a base plate carrying an
 *  instrument box, a canister and a sensor head. */
const PAYLOAD_GEO = merge([
  box(1, 1, 0.12, 0, 0, -0.44),
  box(0.42, 0.56, 0.6, -0.24, 0.12, -0.08),
  box(0.4, 0.34, 0.8, 0.26, -0.2, 0.02),
  new THREE.CylinderGeometry(0.15, 0.15, 0.5, 8).rotateX(Math.PI / 2).translate(0.24, 0.26, -0.1),
  box(0.2, 0.2, 0.16, -0.24, 0.12, 0.3),
])

/** High-gain dish on its gimbal (the origin): yoke, a shell bowl facing +Y
 *  and a feed on a mast. */
const DISH_GEO = (() => {
  const bowl = lathe(
    [[0, 0.04], [0.2, 0.06], [0.36, 0.12], [0.5, 0.22], [0.5, 0.26], [0.35, 0.16], [0.2, 0.1], [0, 0.08]],
    20,
  )
  return merge([
    bowl,
    box(0.34, 0.16, 0.22, 0, -0.06, 0),
    new THREE.CylinderGeometry(0.03, 0.03, 0.34, 6).translate(0, 0.25, 0),
    new THREE.CylinderGeometry(0.07, 0.04, 0.1, 6).translate(0, 0.44, 0),
  ])
})()

export const STATION_GEOMETRIES: Record<StationPartType, THREE.BufferGeometry> = {
  stnTruss: TRUSS_GEO,
  stnSegment: SEGMENT_GEO,
  stnNode: NODE_GEO,
  stnModule: MODULE_GEO,
  stnWing: WING_GEO,
  stnJoint: JOINT_GEO,
  stnRadiator: RADIATOR_GEO,
  stnCarriage: CARRIAGE_GEO,
  stnPayload: PAYLOAD_GEO,
  stnDish: DISH_GEO,
}

const ACCENT = set('stnTruss', 'stnJoint', 'stnCarriage', 'stnWing', 'clevis', 'claw', 'piston', 'flange', 'pipe', 'bolt', 'vent', 'antenna')

export const STATION_STYLE: PatternStyle = {
  scatter: 0.6,
  copyMode: 'ring',
  wireTypes: set('stnWing', 'stnRadiator', 'stnModule', 'stnSegment', 'stnNode'),
  wireCount: 16,
  trackPreferred: set('stnModule', 'stnDish', 'claw', 'stnNode'),
  material: (t) => {
    switch (t) {
      case 'stnModule': return spec('main', 0.24, true, true, 1, 0.3)
      case 'stnNode': return spec('main', 0.22, true, true, 1, 0.2)
      case 'stnSegment': return spec('main', 0.26, true, true, 1, 0.1)
      case 'stnRadiator': return spec('main', 0.16, true, true, 1.3, 0.34)
      case 'stnWing': return spec('accent', 0.1, true, true, 1.8, 0.04)
      case 'stnDish': return spec('main', 0.14, false, false, 1.4, 0.22)
      case 'stnPayload': return spec('main', 0.3, true, true, 1, 0.06)
      case 'box': return spec('main', 0.3, true, true)
      default: return ACCENT.has(t) ? spec('accent', 0.3, true, false) : spec('main', 0.22, true, true)
    }
  },
}
