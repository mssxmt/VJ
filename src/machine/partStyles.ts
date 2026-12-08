// Part geometries and per-pattern render styles for the instanced renderer.
// Every pattern shares the same dark-chrome surface family (metalness 1 +
// PMREM env, palette-tinted) so worlds differ in STRUCTURE while the object
// still reads as the same instrument; styles only choose which parts are
// accent-toned, faceted, panel-engraved, wired and preferred by the HUD.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { PartType } from './generate'
import type { PatternId } from './patterns'
import { lathe, sharpLathe, tube } from './geometryKit'
import { set, spec, type PatternStyle } from './styleKit'
import { ACCELERATOR_GEOMETRIES, ACCELERATOR_STYLE, type AcceleratorPartType } from './grammars/acceleratorParts'
import { SATELLITE_GEOMETRIES, SATELLITE_STYLE, type SatellitePartType } from './grammars/satelliteParts'
import { STATION_GEOMETRIES, STATION_STYLE, type StationPartType } from './grammars/stationParts'

export type { MaterialSpec, PatternStyle } from './styleKit'

export type RenderedPartType = Exclude<PartType, 'anchor'>


const VENT_GEO = (() => {
  const fins: THREE.BufferGeometry[] = []
  for (let i = 0; i < 6; i++) {
    const f = new THREE.BoxGeometry(0.6, 0.03, 0.18)
    f.translate(0, (i - 2.5) * 0.07, 0)
    fins.push(f)
  }
  return mergeGeometries(fins)!
})()

/** Spur gear: unit diameter in XZ, axis +Y, 0.12 thick, with a bore. */
const GEAR_GEO = (() => {
  const teeth = 14
  const outer = 0.5
  const root = 0.41
  const pitch = (Math.PI * 2) / teeth
  const shape = new THREE.Shape()
  for (let k = 0; k < teeth; k++) {
    const a = k * pitch
    const pts: [number, number][] = [
      [root, a], [outer, a + pitch * 0.14], [outer, a + pitch * 0.42], [root, a + pitch * 0.56],
    ]
    for (const [i, [r, t]] of pts.entries()) {
      const x = Math.cos(t) * r
      const y = Math.sin(t) * r
      if (k === 0 && i === 0) shape.moveTo(x, y)
      else shape.lineTo(x, y)
    }
  }
  shape.closePath()
  const bore = new THREE.Path()
  bore.absarc(0, 0, 0.12, 0, Math.PI * 2, true)
  shape.holes.push(bore)
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false, curveSegments: 12 })
  g.rotateX(-Math.PI / 2)
  g.translate(0, -0.06, 0)
  g.clearGroups()
  return g
})()

/** Bolted flange: stepped ring (axis +Y) with eight hex bolt heads. */
const FLANGE_GEO = (() => {
  const ring = lathe([[0.14, -0.06], [0.5, -0.06], [0.5, 0.02], [0.45, 0.06], [0.28, 0.06], [0.28, 0.13], [0.14, 0.13], [0.14, -0.06]], 32)
  const parts: THREE.BufferGeometry[] = [ring]
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8
    const head = new THREE.CylinderGeometry(0.035, 0.035, 0.04, 6)
    head.translate(Math.cos(a) * 0.37, 0.08, Math.sin(a) * 0.37)
    parts.push(head)
  }
  return mergeGeometries(parts)!
})()


/** Hydraulic barrel: unit height along Y, end collars and a rod gland. */
const PISTON_GEO = sharpLathe(
  [[0, -0.5], [0.5, -0.5], [0.5, -0.4], [0.43, -0.4], [0.43, 0.34], [0.5, 0.34], [0.5, 0.46], [0.3, 0.46], [0.3, 0.5], [0, 0.5]],
  20,
)

/** Joint knuckle: block with a through-pin along local X (the hinge axis). */
const CLEVIS_GEO = (() => {
  const block = new THREE.BoxGeometry(0.62, 0.7, 0.62)
  const pin = new THREE.CylinderGeometry(0.17, 0.17, 1, 12).rotateZ(Math.PI / 2)
  const capA = new THREE.CylinderGeometry(0.23, 0.23, 0.08, 6).rotateZ(Math.PI / 2).translate(0.5, 0, 0)
  const capB = capA.clone().translate(-1, 0, 0)
  return mergeGeometries([block, pin, capA, capB])!
})()

/** Machined hub housing: faceted shell with an equatorial flange band. */
const HOUSING_GEO = lathe(
  [[0, -0.5], [0.22, -0.5], [0.3, -0.45], [0.42, -0.36], [0.48, -0.22], [0.5, -0.08], [0.57, -0.08], [0.57, 0.08],
    [0.5, 0.08], [0.48, 0.22], [0.42, 0.36], [0.3, 0.45], [0.22, 0.5], [0, 0.5]],
  16,
)

/** Two-finger gripper on a wrist block, opening along +Y. */
const CLAW_GEO = (() => {
  const wrist = new THREE.BoxGeometry(0.56, 0.3, 0.56)
  const finger = (side: number) =>
    new THREE.BoxGeometry(0.12, 0.72, 0.2).translate(0, 0.36, 0).rotateZ(-side * 0.32).translate(side * 0.16, 0.12, 0)
  return mergeGeometries([wrist, finger(1), finger(-1)])!
})()

/** Hoop lies in the XZ plane (normal +Y) like every lathe ring, so a ring's
 *  spin axis is simply its local Y. */
const HOOP_GEO = new THREE.TorusGeometry(1, 0.022, 8, 128).rotateX(Math.PI / 2)

const BASE_GEOMETRIES: Record<Exclude<RenderedPartType, SatellitePartType | StationPartType | AcceleratorPartType>, THREE.BufferGeometry> = {
  // machine
  core: new THREE.BoxGeometry(1, 1, 1),
  box: new THREE.BoxGeometry(1, 1, 1),
  pipe: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  fin: new THREE.BoxGeometry(1, 0.6, 0.05),
  antenna: new THREE.ConeGeometry(0.3, 1, 6),
  ring: new THREE.TorusGeometry(0.5, 0.08, 20, 48),
  greeble: new THREE.BoxGeometry(0.3, 0.3, 0.3),
  spike: new THREE.ConeGeometry(0.16, 1, 4),
  bolt: lathe([[0, 0], [0.16, 0], [0.16, 0.04], [0.1, 0.04], [0.1, 0.16], [0, 0.16]], 12),
  cable: tube([[0, -0.4, 0], [0.35, -0.1, 0.15], [0.3, 0.35, -0.15], [-0.1, 0.45, 0.1], [-0.4, 0.2, 0]], 18, 0.045),
  vent: VENT_GEO,
  strut: new THREE.BoxGeometry(1, 1, 1),
  // mechanical joints and drives
  housing: HOUSING_GEO,
  piston: PISTON_GEO,
  clevis: CLEVIS_GEO,
  claw: CLAW_GEO,
  gear: GEAR_GEO,
  flange: FLANGE_GEO,
  // grammars (patternGenerators.ts): unit-sized so the grammar's scale IS
  // the world size (node radius, rod diameter x length, ring radius...)
  node: new THREE.IcosahedronGeometry(1, 1),
  rod: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  crystal: lathe([[0, -0.5], [0.5, -0.3], [0.5, 0.28], [0, 0.5]], 6),
  hoop: HOOP_GEO,
  band: lathe([[1, -0.07], [1, 0.07], [0.95, 0.07], [0.95, -0.07], [1, -0.07]], 96),
  disc: new THREE.CylinderGeometry(0.5, 0.5, 0.08, 48),
  plate: new THREE.BoxGeometry(1, 0.08, 1),
  hexplate: new THREE.CylinderGeometry(0.5, 0.5, 0.1, 6),
  voxel: new THREE.BoxGeometry(1, 1, 1),
}

/** Grammar vocabularies are declared in their own modules; a name clash
 *  would silently swap one grammar's part for another's, so fail loudly. */
function mergeVocabularies(...vocabularies: Record<string, THREE.BufferGeometry>[]): Record<string, THREE.BufferGeometry> {
  const out: Record<string, THREE.BufferGeometry> = {}
  for (const vocabulary of vocabularies) {
    for (const [type, geometry] of Object.entries(vocabulary)) {
      if (Object.hasOwn(out, type)) throw new Error(`Part type "${type}" is declared twice`)
      out[type] = geometry
    }
  }
  return out
}

export const PART_GEOMETRIES = mergeVocabularies(
  BASE_GEOMETRIES, SATELLITE_GEOMETRIES, STATION_GEOMETRIES, ACCELERATOR_GEOMETRIES,
) as Record<RenderedPartType, THREE.BufferGeometry>

// Lazy per-type edge geometries, shared by both decks (read-only).
const EDGE_GEOS = new Map<RenderedPartType, THREE.EdgesGeometry>()
export function edgesFor(type: RenderedPartType): THREE.EdgesGeometry {
  let g = EDGE_GEOS.get(type)
  if (!g) {
    g = new THREE.EdgesGeometry(PART_GEOMETRIES[type], 30)
    EDGE_GEOS.set(type, g)
  }
  return g
}


const MACHINE_SMOOTH = set('ring', 'cable', 'bolt')
const MACHINE_ACCENT = set('pipe', 'ring', 'greeble', 'antenna', 'spike', 'bolt', 'cable')

export const PATTERN_STYLES: Record<PatternId, PatternStyle> = {
  satellite: SATELLITE_STYLE,
  station: STATION_STYLE,
  accelerator: ACCELERATOR_STYLE,
  machine: {
    scatter: 1,
    copyMode: 'radial',
    wireTypes: set('core', 'box', 'fin', 'vent', 'strut'),
    wireCount: 8,
    trackPreferred: set('antenna', 'ring', 'spike'),
    material: (t) => spec(MACHINE_ACCENT.has(t) ? 'accent' : 'main', MACHINE_ACCENT.has(t) ? 0.32 : 0.2, !MACHINE_SMOOTH.has(t), true),
  },
  lattice: {
    scatter: 0.55,
    copyMode: 'radial',
    wireTypes: set('plate'),
    wireCount: 8,
    trackPreferred: set('node'),
    material: (t) =>
      t === 'node' ? spec('accent', 0.25, true, false)
        : t === 'rod' ? spec('main', 0.16, false, false)
          : spec('main', 0.2, true, true),
  },
  shard: {
    scatter: 1,
    copyMode: 'radial',
    wireTypes: set('crystal'),
    wireCount: 10,
    trackPreferred: set('crystal'),
    material: (t) => (t === 'crystal' ? spec('main', 0.06, true, false, 1.25, 0.1) : spec('accent', 0.12, true, false, 1.2)),
  },
  gyro: {
    scatter: 1,
    copyMode: 'radial',
    wireTypes: set('disc', 'band'),
    wireCount: 8,
    trackPreferred: set('node', 'disc', 'spike'),
    material: (t) =>
      // Rings are the subject here: bright polished chrome, not the dark
      // accent tone the machine uses for its secondary parts.
      t === 'hoop' ? spec('main', 0.1, false, false, 1.2, 0.25)
        : t === 'band' ? spec('main', 0.16, false, true, 1.1, 0.15)
          : t === 'spike' ? spec('accent', 0.3, true, false)
            : t === 'disc' ? spec('main', 0.2, false, true)
              : spec('main', 0.22, true, false),
  },
  stack: {
    scatter: 0.4,
    copyMode: 'ring',
    wireTypes: set('disc', 'hexplate', 'plate'),
    wireCount: 12,
    trackPreferred: set('hexplate', 'disc', 'bolt'),
    material: (t) =>
      t === 'rod' || t === 'bolt' ? spec('accent', 0.25, false, false)
        : t === 'node' ? spec('main', 0.22, true, false)
          // Big flat slice faces mirror the whole env at grazing angles and
          // read as grey plastic; the darker tone keeps them dark chrome.
          : spec('accent', 0.26, true, true, 0.8),
  },
  voxel: {
    scatter: 0.5,
    copyMode: 'ring',
    wireTypes: set('voxel'),
    wireCount: 24,
    trackPreferred: set('voxel'),
    material: () => spec('main', 0.22, true, true),
  },
}
