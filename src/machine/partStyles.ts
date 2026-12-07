// Part geometries and per-pattern render styles for the instanced renderer.
// Every pattern shares the same dark-chrome surface family (metalness 1 +
// PMREM env, palette-tinted) so worlds differ in STRUCTURE while the object
// still reads as the same instrument; styles only choose which parts are
// accent-toned, faceted, panel-engraved, wired and preferred by the HUD.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { PartType } from './generate'
import type { PatternId } from './patterns'

export type RenderedPartType = Exclude<PartType, 'anchor'>

const lathe = (pts: readonly [number, number][], segments: number) =>
  new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), segments)

const tube = (pts: readonly [number, number, number][], segments: number, radius: number) =>
  new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))),
    segments,
    radius,
    12,
    false,
  )

const VENT_GEO = (() => {
  const fins: THREE.BufferGeometry[] = []
  for (let i = 0; i < 6; i++) {
    const f = new THREE.BoxGeometry(0.6, 0.03, 0.18)
    f.translate(0, (i - 2.5) * 0.07, 0)
    fins.push(f)
  }
  return mergeGeometries(fins)!
})()

/** Hoop lies in the XZ plane (normal +Y) like every lathe ring, so a ring's
 *  spin axis is simply its local Y. */
const HOOP_GEO = new THREE.TorusGeometry(1, 0.022, 8, 128).rotateX(Math.PI / 2)

export const PART_GEOMETRIES: Record<RenderedPartType, THREE.BufferGeometry> = {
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
  // organism: smooth, high-segment (no crystalline facets)
  nucleus: new THREE.IcosahedronGeometry(1.0, 4),
  blob: new THREE.IcosahedronGeometry(0.7, 3),
  bulb: new THREE.SphereGeometry(0.35, 24, 18),
  stalk: tube([[0, -0.5, 0], [0.1, -0.2, 0.05], [-0.08, 0.1, -0.05], [0.05, 0.4, 0.03], [0, 0.5, 0]], 24, 0.06),
  tendril: tube([[0, -0.6, 0], [0.15, -0.3, 0.1], [-0.15, 0, -0.1], [0.2, 0.3, 0.05], [-0.1, 0.55, -0.08], [0.05, 0.7, 0]], 32, 0.04),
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
  vertebra: lathe([[0, -0.3], [0.34, -0.3], [0.38, -0.24], [0.24, -0.14], [0.2, 0], [0.24, 0.14], [0.38, 0.24], [0.34, 0.3], [0, 0.3]], 10),
  voxel: new THREE.BoxGeometry(1, 1, 1),
}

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

export interface MaterialSpec {
  tone: 'main' | 'accent'
  /** Lerp of the palette tone toward white (polished mercury reads bright). */
  lighten: number
  roughness: number
  flatShading: boolean
  envMapIntensity: number
  /** Engraved panel-line albedo from the shared atlas (panelTexture.ts). */
  panels: boolean
}

export interface PatternStyle {
  /** How symmetry copies are laid out: 'radial' turns copies about the
   *  object's own axis (they interpenetrate into one denser body); 'ring'
   *  stands them around a circle (tall/columnar grammars would otherwise
   *  just overlap along the axis). */
  copyMode: 'radial' | 'ring'
  wireTypes: ReadonlySet<PartType>
  /** Wire overlays go on the N largest wire-type parts. */
  wireCount: number
  /** HUD brackets favour these silhouettes. */
  trackPreferred: ReadonlySet<PartType>
  /** Scatter distance multiplier. Ordered grammars breathe instead of
   *  exploding: at full reactivity a stack thrown 2 units sideways is a pile
   *  of tiles, not a totem. */
  scatter: number
  material(type: PartType): MaterialSpec
}

const spec = (
  tone: MaterialSpec['tone'],
  roughness: number,
  flatShading: boolean,
  panels: boolean,
  envMapIntensity = 1,
  lighten = 0,
): MaterialSpec => ({ tone, roughness, flatShading, panels, envMapIntensity, lighten })

const set = (...types: PartType[]) => new Set<PartType>(types)

const MACHINE_SMOOTH = set('ring', 'cable', 'bolt')
const MACHINE_ACCENT = set('pipe', 'ring', 'greeble', 'antenna', 'spike', 'bolt', 'cable')

export const PATTERN_STYLES: Record<PatternId, PatternStyle> = {
  machine: {
    scatter: 1,
    copyMode: 'radial',
    wireTypes: set('core', 'box', 'fin', 'vent', 'strut'),
    wireCount: 8,
    trackPreferred: set('antenna', 'ring', 'spike'),
    material: (t) => spec(MACHINE_ACCENT.has(t) ? 'accent' : 'main', MACHINE_ACCENT.has(t) ? 0.32 : 0.2, !MACHINE_SMOOTH.has(t), true),
  },
  organism: {
    scatter: 1,
    copyMode: 'radial',
    wireTypes: set(),
    wireCount: 0,
    trackPreferred: set('nucleus', 'bulb'),
    material: (t) =>
      t === 'stalk' || t === 'tendril'
        ? spec('accent', 0.3, false, false, 0.7, 0.45)
        : spec('main', 0.12, false, false, 0.7, 0.6),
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
  spine: {
    scatter: 0.6,
    copyMode: 'ring',
    wireTypes: set('vertebra'),
    wireCount: 10,
    trackPreferred: set('vertebra'),
    material: (t) => (t === 'vertebra' ? spec('main', 0.18, true, true) : spec('accent', 0.28, t === 'spike', false)),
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
