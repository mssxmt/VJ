// Background contracts shared by the background renderers and the registry.
export type BackgroundKind = 'solid' | 'gradient' | 'grid' | 'tunnel' | 'noiseField' | 'starfield'

export const BACKGROUND_KINDS: readonly BackgroundKind[] = [
  'solid', 'gradient', 'grid', 'tunnel', 'noiseField', 'starfield',
]

export interface BackgroundParamDef {
  id: string
  label: string
  min: number
  max: number
  default: number
}

/** Numeric background parameters (registry ids: background.<id>). */
export const BACKGROUND_PARAM_DEFS: readonly BackgroundParamDef[] = [
  { id: 'density', label: 'Density', min: 0, max: 1, default: 0.5 },
  { id: 'speed', label: 'Speed', min: 0, max: 2, default: 0.4 },
  { id: 'depth', label: 'Depth', min: 0, max: 1, default: 0.5 },
  { id: 'scale', label: 'Scale', min: 0.1, max: 4, default: 1 },
]

export interface BackgroundProps {
  kind: BackgroundKind
  params: Record<string, number>
  /** Two doc-level colors: [primary, secondary]. */
  colors: [string, string]
}
