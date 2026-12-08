// Primary-object pattern registry. `machine.pattern` is an integer index into
// PATTERNS; every pattern is a different construction grammar (silhouette,
// part vocabulary, convulsion language and scatter direction) rendered by the
// same instanced dark-chrome renderer — so scenes differ in STRUCTURE, not
// just in color and seed. Pure module (no three/DOM): params, HUD and tests
// import it.

export type PatternId =
  | 'machine'
  | 'actuator'
  | 'lattice'
  | 'shard'
  | 'gyro'
  | 'stack'
  | 'spine'
  | 'voxel'

/** Index order is persisted in scenes (machine.pattern) — append only. */
export const PATTERNS: readonly PatternId[] = [
  'machine', 'actuator', 'lattice', 'shard', 'gyro', 'stack', 'spine', 'voxel',
]

export const PATTERN_COUNT = PATTERNS.length

/** HUD vocabulary: three-letter app-native codes. */
export const PATTERN_CODE: Record<PatternId, string> = {
  machine: 'MCH',
  actuator: 'ACT',
  lattice: 'LAT',
  shard: 'SHD',
  gyro: 'GYR',
  stack: 'STK',
  spine: 'SPN',
  voxel: 'VOX',
}

export const PATTERN_LABEL: Record<PatternId, string> = {
  machine: 'Machine',
  actuator: 'Actuator',
  lattice: 'Lattice',
  shard: 'Shard',
  gyro: 'Gyro',
  stack: 'Stack',
  spine: 'Spine',
  voxel: 'Voxel',
}

export function patternFromValue(value: number): PatternId {
  const i = Math.round(Number.isFinite(value) ? value : 0)
  return PATTERNS[Math.min(PATTERN_COUNT - 1, Math.max(0, i))]
}
