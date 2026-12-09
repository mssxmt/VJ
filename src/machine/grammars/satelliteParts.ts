// Satellite part vocabulary (bus, decks, accordion solar wings, dish, booms,
// thrusters, radiators, star trackers): geometries and render style. Unit-sized
// like the base vocabulary, so the grammar's scale is the world size. Type
// names carry the grammar's prefix: vocabularies merge into one table.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { lathe, sharpLathe } from '../geometryKit'
import { set, spec, type PatternStyle } from '../styleKit'

export type SatellitePartType =
  | 'satBus'
  | 'satDeck'
  | 'satPanel'
  | 'satYoke'
  | 'satDish'
  | 'satMast'
  | 'satBoom'
  | 'satThruster'
  | 'satRadiator'
  | 'satTracker'
  | 'satTank'

/** Mixed indexed / non-indexed sources merged into one non-indexed buffer. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((part) => {
    const g = part.index ? part.toNonIndexed() : part
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name)
    }
    g.clearGroups()
    return g
  })
  const merged = mergeGeometries(flat)
  if (!merged) throw new Error('satellite geometry merge failed')
  return merged
}

/** Thin box from `a` to `b` (square section `w`). */
function bar(a: THREE.Vector3, b: THREE.Vector3, w: number): THREE.BufferGeometry {
  const dir = b.clone().sub(a)
  const geo = new THREE.BoxGeometry(w, dir.length(), w)
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()))
  geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
  return geo
}

/** Square with cut corners, extruded along Y with chamfered rims: unit
 *  footprint and height, centred. `rim` is the chamfer height (the part's
 *  Y scale stretches it with the body). */
function chamferedPrism(cut: number, bevel: number, rim: number): THREE.BufferGeometry {
  const a = 0.5 - bevel
  const c = cut
  const shape = new THREE.Shape()
  shape.moveTo(a - c, -a)
  shape.lineTo(a, -a + c)
  shape.lineTo(a, a - c)
  shape.lineTo(a - c, a)
  shape.lineTo(-a + c, a)
  shape.lineTo(-a, a - c)
  shape.lineTo(-a, -a + c)
  shape.lineTo(-a + c, -a)
  shape.closePath()
  const depth = 1 - 2 * rim
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: rim, bevelSize: bevel, bevelSegments: 1,
  })
  geo.translate(0, 0, -depth / 2)
  geo.rotateX(-Math.PI / 2)
  geo.clearGroups()
  return geo
}

/** Bus: a chamfered box clad in 2 x 2 raised MLI facets per side, the
 *  faceted body every other part mounts on. Facets stay inside the flat of
 *  each side so the chamfers read as clean edges. */
const BUS_GEO = (() => {
  const parts: THREE.BufferGeometry[] = [chamferedPrism(0.13, 0.05, 0.05)]
  for (let side = 0; side < 4; side++) {
    for (const t of [-0.16, 0.16]) {
      for (const y of [-0.21, 0.21]) {
        parts.push(new THREE.BoxGeometry(0.28, 0.38, 0.05).translate(t, y, 0.5).rotateY((side * Math.PI) / 2))
      }
    }
  }
  return merge(parts)
})()

/** Equipment deck: the bus outline as a slab with a chamfered lip. */
const DECK_GEO = chamferedPrism(0.12, 0.02, 0.25)

/** Solar panel: 4 x 3 cells recessed in a machined frame, hinge knuckles on
 *  the inboard edge (local -X). The cell gaps are what the wire overlay draws. */
const PANEL_GEO = (() => {
  const parts: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(1, 0.014, 1).translate(0, -0.004, 0),
    new THREE.BoxGeometry(1, 0.05, 0.022).translate(0, 0.004, 0.489),
    new THREE.BoxGeometry(1, 0.05, 0.022).translate(0, 0.004, -0.489),
    new THREE.BoxGeometry(0.022, 0.05, 0.956).translate(0.489, 0.004, 0),
    new THREE.BoxGeometry(0.022, 0.05, 0.956).translate(-0.489, 0.004, 0),
  ]
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 3; k++) {
      parts.push(new THREE.BoxGeometry(0.225, 0.022, 0.3).translate(-0.5 + 0.02 + 0.1125 + i * 0.245, 0.011, -0.5 + 0.025 + 0.15 + k * 0.325))
    }
  }
  for (const z of [-0.3, 0.3]) {
    parts.push(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 8).rotateX(Math.PI / 2).translate(-0.5, 0, z))
  }
  return merge(parts)
})()

/** Wing yoke: an A-frame plate (narrow at the bus, local -X) with a drive
 *  block at the root and the hinge bar the first panel hangs on (+X). */
const YOKE_GEO = (() => {
  const shape = new THREE.Shape()
  shape.moveTo(-0.5, -0.12)
  shape.lineTo(0.5, -0.5)
  shape.lineTo(0.5, 0.5)
  shape.lineTo(-0.5, 0.12)
  shape.closePath()
  const hole = new THREE.Path()
  hole.moveTo(-0.3, -0.04)
  hole.lineTo(-0.3, 0.04)
  hole.lineTo(0.4, 0.36)
  hole.lineTo(0.4, -0.36)
  hole.closePath()
  shape.holes.push(hole)
  const plate = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: false })
  plate.translate(0, 0, -0.035)
  plate.rotateX(-Math.PI / 2)
  const spine = new THREE.BoxGeometry(1, 0.1, 0.07)
  const drive = new THREE.BoxGeometry(0.2, 0.2, 0.3).translate(-0.44, 0, 0)
  const hinge = new THREE.CylinderGeometry(0.035, 0.035, 1, 8).rotateX(Math.PI / 2).translate(0.5, 0, 0)
  return merge([plate, spine, drive, hinge])
})()

/** High-gain dish: paraboloid shell (axis +Y, vertex at the origin) with a
 *  rim lip, a back mount and a feed on three struts at the focus. */
const DISH_GEO = (() => {
  const f = 0.3
  const t = 0.025
  const steps = 6
  const profile: [number, number][] = [[0, -t]]
  for (let k = 1; k <= steps; k++) {
    const r = (0.5 * k) / steps
    profile.push([r, (r * r) / (4 * f) - t])
  }
  const rim = 0.25 / (4 * f)
  profile.push([0.52, rim - t], [0.52, rim])
  for (let k = steps; k >= 0; k--) {
    const r = (0.5 * k) / steps
    profile.push([r, (r * r) / (4 * f)])
  }
  const shell = lathe(profile, 24)
  const mount = new THREE.CylinderGeometry(0.08, 0.11, 0.1, 10).translate(0, -t - 0.05, 0)
  const focus = new THREE.Vector3(0, f, 0)
  const parts: THREE.BufferGeometry[] = [shell, mount]
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2
    parts.push(bar(new THREE.Vector3(Math.cos(a) * 0.46, rim * 0.92, Math.sin(a) * 0.46), focus, 0.016))
  }
  parts.push(new THREE.CylinderGeometry(0.035, 0.065, 0.09, 8).translate(0, f + 0.02, 0))
  return merge(parts)
})()

/** Dish mast head: turned gimbal base (axis +Y) the dish pivots on. */
const MAST_GEO = sharpLathe(
  [[0, -0.5], [0.5, -0.5], [0.5, -0.36], [0.3, -0.36], [0.3, 0.2], [0.42, 0.2], [0.42, 0.5], [0, 0.5]],
  12,
)

/** Deployable boom: hex tube with end fittings, unit length along Y. */
const BOOM_GEO = sharpLathe(
  [[0, -0.5], [0.5, -0.5], [0.5, -0.42], [0.34, -0.42], [0.34, 0.42], [0.5, 0.42], [0.5, 0.5], [0, 0.5]],
  6,
)

/** Thruster: bell nozzle opening toward -Y, chamber and mounting flange
 *  (top at +0.4). The inner bell is part of the closed profile, so it is
 *  visible looking up the nozzle. */
const THRUSTER_GEO = sharpLathe(
  [[0, -0.15], [0.12, -0.2], [0.26, -0.33], [0.38, -0.5], [0.42, -0.5], [0.3, -0.3], [0.17, -0.12], [0.15, -0.02],
    [0.22, 0.04], [0.22, 0.3], [0.3, 0.3], [0.3, 0.4], [0, 0.4]],
  14,
)

/** Radiator: a plate with raised coolant ribs along local X. */
const RADIATOR_GEO = (() => {
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(1, 0.02, 1)]
  for (let k = 0; k < 6; k++) parts.push(new THREE.BoxGeometry(0.92, 0.035, 0.035).translate(0, 0.02, -0.4 + k * 0.16))
  return merge(parts)
})()

/** Star tracker: electronics box with a light baffle opening toward +Y. */
const TRACKER_GEO = merge([
  new THREE.BoxGeometry(0.5, 0.4, 0.5).translate(0, -0.2, 0),
  new THREE.CylinderGeometry(0.25, 0.16, 0.4, 10).translate(0, 0.2, 0),
])

/** Propellant tank: capsule along Y, unit diameter and height. */
const TANK_GEO = lathe(
  [[0, -0.5], [0.25, -0.46], [0.42, -0.36], [0.5, -0.2], [0.5, 0.2], [0.42, 0.36], [0.25, 0.46], [0, 0.5]],
  14,
)

export const SATELLITE_GEOMETRIES: Record<SatellitePartType, THREE.BufferGeometry> = {
  satBus: BUS_GEO,
  satDeck: DECK_GEO,
  satPanel: PANEL_GEO,
  satYoke: YOKE_GEO,
  satDish: DISH_GEO,
  satMast: MAST_GEO,
  satBoom: BOOM_GEO,
  satThruster: THRUSTER_GEO,
  satRadiator: RADIATOR_GEO,
  satTracker: TRACKER_GEO,
  satTank: TANK_GEO,
}

export const SATELLITE_STYLE: PatternStyle = {
  scatter: 0.65,
  // Two satellites turned about one axis would share a bus: copies fly in
  // formation instead.
  copyMode: 'ring',
  wireTypes: set('satBus', 'satPanel', 'satRadiator', 'satDeck'),
  wireCount: 12,
  trackPreferred: set('satDish', 'satThruster', 'satTracker'),
  material: (t) => {
    switch (t) {
      case 'satBus': return spec('main', 0.22, true, true, 1.1, 0.22)
      case 'satDeck': return spec('main', 0.18, true, false, 1.2, 0.3)
      // Cells: dark glossy glass, so the wings read as arrays, not plating.
      case 'satPanel': return spec('accent', 0.1, true, false, 1.7, 0.06)
      case 'satYoke': return spec('main', 0.2, true, false, 1.1, 0.2)
      case 'satDish': return spec('main', 0.1, false, false, 1.3, 0.3)
      case 'satBoom':
      case 'satMast': return spec('main', 0.12, false, false, 1.1, 0.25)
      case 'satRadiator': return spec('main', 0.16, true, true, 1.3, 0.34)
      case 'satTank': return spec('main', 0.14, false, false, 1.2, 0.18)
      case 'satThruster': return spec('accent', 0.28, false, false, 1, 0.1)
      case 'box': return spec('main', 0.3, true, true, 1, 0.12)
      default: return spec('accent', 0.3, true, false)
    }
  },
}
