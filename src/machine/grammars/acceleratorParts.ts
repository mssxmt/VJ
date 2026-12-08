// Accelerator part vocabulary (a particle accelerator: magnet ring, beam pipe, detector): geometries and render style. Unit-sized
// like the base vocabulary, so the grammar's scale is the world size. Type
// names carry the grammar's prefix: vocabularies merge into one table.
import * as THREE from 'three'
import { set, spec, type PatternStyle } from '../styleKit'

export type AcceleratorPartType = 'accMagnet'

export const ACCELERATOR_GEOMETRIES: Record<AcceleratorPartType, THREE.BufferGeometry> = {
  accMagnet: new THREE.BoxGeometry(1, 1, 1),
}

export const ACCELERATOR_STYLE: PatternStyle = {
  scatter: 0.8,
  copyMode: 'ring',
  wireTypes: set('accMagnet'),
  wireCount: 8,
  trackPreferred: set('accMagnet'),
  material: () => spec('main', 0.2, true, true),
}
