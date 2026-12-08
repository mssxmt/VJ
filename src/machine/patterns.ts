// Primary-object pattern registry. `machine.pattern` is an integer index into
// PATTERNS; every pattern is a different construction grammar (silhouette,
// part vocabulary, convulsion language and scatter direction) rendered by the
// same instanced dark-chrome renderer — so scenes differ in STRUCTURE, not
// just in color and seed. Pure module (no three/DOM): params, HUD and tests
// import it.

export type PatternId =
  | 'machine'
  | 'satellite'
  | 'lattice'
  | 'shard'
  | 'gyro'
  | 'stack'
  | 'station'
  | 'voxel'
  | 'accelerator'

/** Index order is persisted in scenes (machine.pattern): new patterns are
 *  appended. A slot may be redesigned in place (1 actuator → satellite,
 *  6 spine → station); saved scenes then open on the redesign, by intent —
 *  the old objects were replaced, not kept as alternatives. */
export const PATTERNS: readonly PatternId[] = [
  'machine', 'satellite', 'lattice', 'shard', 'gyro', 'stack', 'station', 'voxel', 'accelerator',
]

export const PATTERN_COUNT = PATTERNS.length

/** HUD vocabulary: three-letter app-native codes. */
export const PATTERN_CODE: Record<PatternId, string> = {
  machine: 'MCH',
  satellite: 'SAT',
  lattice: 'LAT',
  shard: 'SHD',
  gyro: 'GYR',
  stack: 'STK',
  station: 'STN',
  voxel: 'VOX',
  accelerator: 'ACC',
}

export const PATTERN_LABEL: Record<PatternId, string> = {
  machine: 'Machine',
  satellite: 'Satellite',
  lattice: 'Lattice',
  shard: 'Shard',
  gyro: 'Gyro',
  stack: 'Stack',
  station: 'Station',
  voxel: 'Voxel',
  accelerator: 'Accelerator',
}

export function patternFromValue(value: number): PatternId {
  const i = Math.round(Number.isFinite(value) ? value : 0)
  return PATTERNS[Math.min(PATTERN_COUNT - 1, Math.max(0, i))]
}
