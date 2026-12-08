// Accelerator part vocabulary (a collider ring: C-yoke dipoles on rail-bed
// stands, split quadrupoles, RF cavities under klystrons, an onion detector
// with sliding sectors and split endcaps, beam bunches):
// geometries and render style. Unit-sized like the base vocabulary, so the
// grammar's scale is the world size. Type names carry the grammar's prefix:
// vocabularies merge into one table.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { lathe } from '../geometryKit'
import { set, spec, type PatternStyle } from '../styleKit'

export type AcceleratorPartType =
  | 'accDipole'
  | 'accStand'
  | 'accQuadHalf'
  | 'accCavity'
  | 'accKlystron'
  | 'accTracker'
  | 'accSector'
  | 'accMuon'
  | 'accEndcap'
  | 'accBunch'

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z)

const cylinder = (r: number, h: number, segments: number) => new THREE.CylinderGeometry(r, r, h, segments)

/** Extrusions are non-indexed and grouped; mergeGeometries needs one kind. */
const merge = (parts: THREE.BufferGeometry[]) => {
  const flat = parts.some((p) => !p.index)
  const list = parts.map((p) => {
    const g = flat && p.index ? p.toNonIndexed() : p
    g.clearGroups()
    return g
  })
  return mergeGeometries(list)!
}

/** A prism along Y (centred, given length) whose cross-section is drawn in
 *  local XZ by `draw` (shape coordinates (x, z)). */
function prismY(draw: (s: THREE.Shape) => void, length: number, curveSegments = 8): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  draw(shape)
  return new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, curveSegments })
    .rotateX(Math.PI / 2)
    .translate(0, length / 2, 0)
}

/** Wedge of a polygonal tube around Y between the rays at angles a0..a1
 *  (from +X toward +Z), with flat faces at apothem fIn and fOut. */
const wedge = (fIn: number, fOut: number, a0: number, a1: number, length: number) =>
  prismY((s) => {
    s.moveTo(fIn, fIn * Math.tan(a0))
    s.lineTo(fOut, fOut * Math.tan(a0))
    s.lineTo(fOut, fOut * Math.tan(a1))
    s.lineTo(fIn, fIn * Math.tan(a1))
    s.closePath()
  }, length)

/** How far a dipole's coil saddles (and the bus-bar lugs on them) reach
 *  along the beam from its centre: proud of its faces at +-0.5. */
export const DIPOLE_HALF_LENGTH = 0.59

/** C-yoke dipole: beam along X, ring normal +Y, yoke back at +Z (toward the
 *  ring centre) and the gap open at -Z, so the magnet can slide off the beam
 *  toward the centre. Coil saddles stand proud of both faces; the underside
 *  is flat at y = -0.5, where the stand meets it. */
const DIPOLE_GEO = (() => {
  const parts: THREE.BufferGeometry[] = [
    box(1, 0.38, 1, 0, 0.31, 0),
    box(1, 0.38, 1, 0, -0.31, 0),
    box(1, 0.24, 0.2, 0, 0, 0.4),
    box(0.92, 0.04, 0.6, 0, 0.1, -0.12),
    box(0.92, 0.04, 0.6, 0, -0.1, -0.12),
  ]
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      parts.push(box(0.1, 0.17, 0.7, x * (DIPOLE_HALF_LENGTH - 0.05), y * 0.235, -0.06))
      parts.push(box(0.08, 0.07, 0.16, x * (DIPOLE_HALF_LENGTH - 0.04), y * 0.3, 0.2))
      parts.push(box(0.04, 0.4, 1.06, x * 0.5, y * 0.3, 0))
    }
  }
  for (let i = 0; i < 6; i++) parts.push(box(0.035, 1, 0.03, -0.42 + i * 0.168, 0, 0.51))
  for (const x of [-0.3, 0.3]) parts.push(box(0.1, 0.08, 0.16, x, 0.54, 0.15))
  return merge(parts)
})()

/** Pedestal under a dipole: a rail bed running along Z (the slide toward the
 *  ring centre) whose rails and jack heads top out at y = +0.5, a column, a
 *  foot plate, gussets, and a screw jack under each head: one pair under the
 *  magnet at home, one where it rests retracted. */
const STAND_GEO = (() => {
  const parts: THREE.BufferGeometry[] = [
    box(1, 0.18, 1, 0, 0.35, 0),
    box(0.6, 0.64, 0.8, 0, -0.06, 0),
    box(1, 0.12, 1, 0, -0.44, 0),
  ]
  for (const x of [-1, 1]) {
    parts.push(box(0.08, 0.05, 0.98, x * 0.3, 0.465, 0))
    parts.push(box(0.05, 0.5, 0.7, x * 0.325, -0.13, 0))
    for (const z of [-0.2, 0.28]) {
      parts.push(cylinder(0.07, 0.06, 8).translate(x * 0.4, 0.47, z))
      parts.push(cylinder(0.05, 0.6, 8).translate(x * 0.4, -0.04, z))
    }
  }
  return merge(parts)
})()

/** How far a quadrupole half reaches across the beam (its split lips). */
export const QUAD_HALF_WIDTH = 0.62

/** Upper half of a split quadrupole: beam along X, split plane y = 0, a
 *  crown and cheeks round a bore of radius ~0.18, two pole tips at ±45° with
 *  their coils, and bolts along the split lips. Nothing stands proud of its
 *  end faces: on the short straights of a large ring it sits a hand's width
 *  from the dipoles either side. */
const QUAD_HALF_GEO = (() => {
  const parts: THREE.BufferGeometry[] = [
    box(1, 0.2, 1, 0, 0.4, 0),
    box(1, 0.3, 0.3, 0, 0.15, 0.35),
    box(1, 0.3, 0.3, 0, 0.15, -0.35),
  ]
  for (const s of [-1, 1]) {
    parts.push(box(0.92, 0.2, 0.16, 0, 0.28, 0).rotateX(s * (Math.PI / 4)))
    parts.push(box(1, 0.12, 0.26, 0, 0.3, 0).rotateX(s * (Math.PI / 4)))
    parts.push(box(1, 0.06, 0.12, 0, 0.03, s * (QUAD_HALF_WIDTH - 0.06)))
    for (const x of [-0.3, 0, 0.3]) parts.push(cylinder(0.04, 0.06, 6).translate(x, 0.09, s * (QUAD_HALF_WIDTH - 0.06)))
  }
  return merge(parts)
})()

/** Five-cell elliptical RF cavity along Y: beam tubes with end flanges and a
 *  pair of higher-order-mode coupler stubs. */
const CAVITY_GEO = (() => {
  const pts: [number, number][] = [[0, -0.5], [0.24, -0.5], [0.24, -0.46], [0.13, -0.46], [0.13, -0.38]]
  const cells = 5
  const span = 0.76 / cells
  for (let c = 0; c < cells; c++) {
    for (let k = 1; k <= 8; k++) pts.push([0.13 + 0.37 * Math.sin((Math.PI * k) / 8), -0.38 + (c + k / 8) * span])
  }
  pts.push([0.13, 0.46], [0.24, 0.46], [0.24, 0.5], [0, 0.5])
  return merge([
    lathe(pts, 16),
    cylinder(0.05, 0.3, 8).rotateX(Math.PI / 2).translate(0, -0.42, 0.2),
    cylinder(0.05, 0.3, 8).rotateX(Math.PI / 2).translate(0, 0.42, -0.2),
  ])
})()

/** Klystron on its oil tank (local Y up, X along the beam below), with a
 *  waveguide run dropping to y = -1, where the cavity's top sits. */
const KLYSTRON_GEO = merge([
  box(1, 0.3, 0.8, 0, -0.35, 0),
  cylinder(0.28, 0.6, 12).translate(0, 0.1, 0),
  cylinder(0.36, 0.1, 12).translate(0, 0.42, 0),
  box(0.5, 0.16, 0.5, 0, 0.55, 0),
  box(0.24, 0.52, 0.14, 0.3, -0.74, 0),
  box(0.36, 0.06, 0.26, 0.3, -0.97, 0),
  box(0.14, 0.22, 0.6, -0.38, -0.08, 0),
])

/** Inner tracker barrel along Y: a 12-sided can with end rings and staves. */
const TRACKER_GEO = (() => {
  const parts: THREE.BufferGeometry[] = [cylinder(0.46, 0.94, 12)]
  for (const y of [-0.48, 0.48]) parts.push(cylinder(0.5, 0.04, 12).translate(0, y, 0))
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2
    parts.push(box(0.05, 0.9, 0.06).rotateY(-a).translate(Math.cos(a) * 0.46, 0, Math.sin(a) * 0.46))
  }
  return merge(parts)
})()

const SECTOR_HALF = Math.PI / 8

/** One eighth of the detector barrel along Y, its bisector on +X: onion
 *  layers (calorimeter, coil cryostat, two return-yoke slabs) stepping
 *  shorter outward, tied by webs just inside the sector's edges. Outer flat
 *  at apothem 1. */
const SECTOR_GEO = (() => {
  const a = SECTOR_HALF
  const parts: THREE.BufferGeometry[] = [
    wedge(0.36, 0.62, -a, a, 1),
    wedge(0.66, 0.74, -a, a, 0.96),
    wedge(0.78, 0.86, -a, a, 0.92),
    wedge(0.9, 1, -a, a, 0.88),
  ]
  for (const s of [-1, 1]) parts.push(wedge(0.62, 0.9, s > 0 ? a - 0.07 : -a + 0.01, s > 0 ? a - 0.01 : -a + 0.07, 0.94))
  parts.push(wedge(0.62, 0.9, -0.03, 0.03, 0.9))
  return merge(parts)
})()

/** Muon chamber plate on a sector's outer flat: local X out of the barrel,
 *  Y along the beam, Z across; a base plate with ribs and edge rails proud
 *  of its outer face. */
const MUON_GEO = (() => {
  const parts: THREE.BufferGeometry[] = [box(0.6, 1, 1, -0.2, 0, 0)]
  for (const y of [-0.3, 0, 0.3]) parts.push(box(0.4, 0.05, 0.96, 0.3, y, 0))
  for (const z of [-0.47, 0.47]) parts.push(box(0.4, 1, 0.06, 0.3, 0, z))
  return merge(parts)
})()

/** Half of an endcap disc: thickness along Y (the beam), the half on +X
 *  (the side it parts toward), a notch round the beam at the split, and
 *  radial ribs proud of both faces. */
const ENDCAP_GEO = (() => {
  const seg = 8
  const plate = prismY((s) => {
    s.moveTo(0, -1)
    for (let k = 1; k <= seg; k++) {
      const t = -Math.PI / 2 + (k * Math.PI) / seg
      s.lineTo(Math.cos(t), Math.sin(t))
    }
    s.lineTo(0, 0.18)
    s.absarc(0, 0, 0.18, Math.PI / 2, -Math.PI / 2, true)
    s.closePath()
  }, 1)
  const parts: THREE.BufferGeometry[] = [plate]
  for (const t of [-0.375, -0.125, 0.125, 0.375].map((k) => k * Math.PI)) {
    parts.push(box(0.66, 1.16, 0.06).rotateY(-t).translate(Math.cos(t) * 0.6, 0, Math.sin(t) * 0.6))
  }
  for (const z of [-0.575, 0.575]) parts.push(box(0.08, 1.1, 0.75, 0.04, 0, z))
  return merge(parts)
})()

/** A beam bunch: a spindle of light along Y. */
const BUNCH_GEO = lathe([[0, -0.5], [0.2, -0.36], [0.42, -0.14], [0.5, 0], [0.42, 0.14], [0.2, 0.36], [0, 0.5]], 10)

export const ACCELERATOR_GEOMETRIES: Record<AcceleratorPartType, THREE.BufferGeometry> = {
  accDipole: DIPOLE_GEO,
  accStand: STAND_GEO,
  accQuadHalf: QUAD_HALF_GEO,
  accCavity: CAVITY_GEO,
  accKlystron: KLYSTRON_GEO,
  accTracker: TRACKER_GEO,
  accSector: SECTOR_GEO,
  accMuon: MUON_GEO,
  accEndcap: ENDCAP_GEO,
  accBunch: BUNCH_GEO,
}

const ACCENT = set('accStand', 'accMuon', 'accQuadHalf', 'accTracker', 'pipe', 'flange')

export const ACCELERATOR_STYLE: PatternStyle = {
  // Heavy plant breathes; it does not burst. Every escape is a legal slide
  // (dipoles off the beam, quadrupole halves apart, sectors outward; bunches
  // never scatter); at 0.3 the halves still flew clear of their pipe at
  // groove reactivity.
  scatter: 0.12,
  copyMode: 'ring',
  wireTypes: set('accDipole', 'accSector', 'accEndcap', 'accKlystron'),
  wireCount: 14,
  trackPreferred: set('accEndcap', 'accCavity', 'accKlystron', 'accDipole'),
  material: (t) => {
    switch (t) {
      case 'accDipole': return spec('main', 0.22, true, true, 1, 0.16)
      case 'accSector': return spec('main', 0.24, true, true, 1, 0.12)
      case 'accEndcap': return spec('main', 0.2, true, true, 1.1, 0.2)
      case 'accCavity': return spec('main', 0.08, false, false, 1.5, 0.45)
      case 'accKlystron': return spec('main', 0.26, true, true, 1, 0.1)
      case 'accBunch': return spec('main', 0.05, false, false, 1.6, 0.85)
      case 'box': return spec('main', 0.3, true, true)
      default: return ACCENT.has(t) ? spec('accent', 0.3, true, false, 1, 0.08) : spec('main', 0.22, true, true)
    }
  },
}
