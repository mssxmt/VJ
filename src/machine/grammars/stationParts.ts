// Station part vocabulary (a space-station frame: truss backbone, modules, radiators, arm): geometries and render style. Unit-sized
// like the base vocabulary, so the grammar's scale is the world size. Type
// names carry the grammar's prefix: vocabularies merge into one table.
import * as THREE from 'three'
import { set, spec, type PatternStyle } from '../styleKit'

export type StationPartType = 'stnTruss'

export const STATION_GEOMETRIES: Record<StationPartType, THREE.BufferGeometry> = {
  stnTruss: new THREE.BoxGeometry(1, 1, 1),
}

export const STATION_STYLE: PatternStyle = {
  scatter: 0.8,
  copyMode: 'ring',
  wireTypes: set('stnTruss'),
  wireCount: 8,
  trackPreferred: set('stnTruss'),
  material: () => spec('main', 0.2, true, true),
}
