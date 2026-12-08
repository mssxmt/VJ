// Satellite part vocabulary (a satellite: bus, folding solar wings, dishes, booms, thrusters): geometries and render style. Unit-sized
// like the base vocabulary, so the grammar's scale is the world size. Type
// names carry the grammar's prefix: vocabularies merge into one table.
import * as THREE from 'three'
import { set, spec, type PatternStyle } from '../styleKit'

export type SatellitePartType = 'satBus'

export const SATELLITE_GEOMETRIES: Record<SatellitePartType, THREE.BufferGeometry> = {
  satBus: new THREE.BoxGeometry(1, 1, 1),
}

export const SATELLITE_STYLE: PatternStyle = {
  scatter: 0.8,
  copyMode: 'ring',
  wireTypes: set('satBus'),
  wireCount: 8,
  trackPreferred: set('satBus'),
  material: () => spec('main', 0.2, true, true),
}
