// Registry for secondary visual layers (families beyond the primary
// machine object surface). Single source of truth for per-kind parameters:
// the scene schema validates against it, the WorldEditor renders sliders from
// it, and the family renderers read the keys it defines.
export type SecondaryLayerKind = 'primitives' | 'swarm' | 'ribbons' | 'rings' | 'spectrum' | 'terrain' | 'conduits'

export interface LayerParamDef {
  id: string
  label: string
  min: number
  max: number
  default: number
  step?: number
  structural: boolean
}


export const SECONDARY_LAYER_KINDS: Record<SecondaryLayerKind, { label: string; params: readonly LayerParamDef[] }> = {
  primitives: {
    label: 'Primitives',
    params: [
      { id: 'count', label: 'Count', min: 4, max: 120, default: 32, step: 1, structural: true },
      { id: 'size', label: 'Size', min: 0.2, max: 4, default: 1, structural: false },
      { id: 'spread', label: 'Spread', min: 1, max: 14, default: 6, structural: true },
      { id: 'arrangement', label: 'Arrangement', min: 0, max: 2, default: 0, step: 1, structural: true },
      { id: 'jitter', label: 'Jitter', min: 0, max: 1, default: 0.3, structural: true },
      { id: 'spin', label: 'Spin', min: -1, max: 1, default: 0.1, structural: false },
      { id: 'pulse', label: 'Pulse', min: 0, max: 1, default: 0.4, structural: false },
    ],
  },
  swarm: {
    label: 'Swarm',
    params: [
      { id: 'count', label: 'Count', min: 100, max: 4000, default: 1500, step: 10, structural: true },
      { id: 'size', label: 'Size', min: 0.01, max: 0.2, default: 0.05, structural: false },
      { id: 'spread', label: 'Spread', min: 2, max: 24, default: 10, structural: false },
      { id: 'speed', label: 'Speed', min: 0, max: 3, default: 0.8, structural: false },
      { id: 'orbit', label: 'Orbit', min: 0, max: 1, default: 0.6, structural: false },
      { id: 'burst', label: 'Burst', min: 0, max: 1, default: 0.5, structural: false },
    ],
  },
  ribbons: {
    label: 'Ribbons',
    params: [
      { id: 'strands', label: 'Strands', min: 1, max: 24, default: 8, step: 1, structural: true },
      { id: 'length', label: 'Length', min: 4, max: 40, default: 18, step: 1, structural: true },
      { id: 'width', label: 'Width', min: 0.02, max: 0.5, default: 0.12, structural: false },
      { id: 'curl', label: 'Curl', min: 0, max: 2, default: 0.8, structural: false },
      { id: 'twist', label: 'Twist', min: 0, max: 3, default: 1, structural: false },
      { id: 'speed', label: 'Speed', min: 0, max: 3, default: 0.6, structural: false },
      { id: 'shimmer', label: 'Shimmer', min: 0, max: 1, default: 0.4, structural: false },
    ],
  },
  rings: {
    label: 'Halo rings',
    params: [
      { id: 'count', label: 'Rings', min: 3, max: 32, default: 12, step: 1, structural: true },
      { id: 'radius', label: 'Radius', min: 1, max: 14, default: 6, structural: false },
      { id: 'spread', label: 'Spread', min: 0, max: 1, default: 0.55, structural: false },
      { id: 'tilt', label: 'Tilt', min: 0, max: 1, default: 0.35, structural: false },
      { id: 'speed', label: 'Precess', min: 0, max: 3, default: 0.5, structural: false },
      { id: 'react', label: 'React', min: 0, max: 1, default: 0.6, structural: false },
    ],
  },
  spectrum: {
    label: 'Spectrum',
    params: [
      { id: 'bars', label: 'Bars', min: 16, max: 96, default: 48, step: 1, structural: true },
      // 0 crown (standing ring), 1 sun (flat, outward), 2 wall (mirrored line)
      { id: 'layout', label: 'Layout', min: 0, max: 2, default: 0, step: 1, structural: true },
      { id: 'radius', label: 'Radius', min: 1, max: 14, default: 5, structural: false },
      { id: 'height', label: 'Height', min: 0.2, max: 6, default: 2.4, structural: false },
      { id: 'width', label: 'Width', min: 0.02, max: 0.5, default: 0.1, structural: false },
      { id: 'spin', label: 'Spin', min: -1, max: 1, default: 0.1, structural: false },
    ],
  },
  terrain: {
    label: 'Terrain',
    params: [
      { id: 'detail', label: 'Detail', min: 16, max: 96, default: 48, step: 1, structural: true },
      { id: 'size', label: 'Size', min: 8, max: 60, default: 30, structural: false },
      { id: 'height', label: 'Height', min: 0, max: 5, default: 1.8, structural: false },
      { id: 'speed', label: 'Speed', min: 0, max: 3, default: 0.8, structural: false },
      { id: 'rough', label: 'Ridges', min: 0, max: 1, default: 0.5, structural: false },
    ],
  },
  conduits: {
    label: 'Conduits',
    params: [
      { id: 'runs', label: 'Runs', min: 1, max: 14, default: 6, step: 1, structural: true },
      { id: 'length', label: 'Legs', min: 2, max: 10, default: 6, step: 1, structural: true },
      { id: 'bundle', label: 'Bundle', min: 1, max: 4, default: 3, step: 1, structural: true },
      { id: 'bore', label: 'Bore', min: 0.02, max: 0.16, default: 0.07, structural: true },
      { id: 'spread', label: 'Spread', min: 4, max: 16, default: 10, structural: true },
      { id: 'valves', label: 'Valves', min: 0, max: 1, default: 0.4, structural: true },
      { id: 'pulse', label: 'Pulse', min: 0, max: 1, default: 0.6, structural: false },
      { id: 'speed', label: 'Flow', min: 0, max: 3, default: 1, structural: false },
    ],
  },
}

export function defaultLayerParams(kind: SecondaryLayerKind): Record<string, number> {
  return Object.fromEntries(SECONDARY_LAYER_KINDS[kind].params.map((p) => [p.id, p.default]))
}

/** Validate + normalize a params record against the kind's registry (finite,
 *  in-range, stepped). Returns a fresh object; throws on invalid input. */
export function normalizeLayerParams(
  kind: SecondaryLayerKind,
  value: Record<string, number>,
): Record<string, number> {
  const def = SECONDARY_LAYER_KINDS[kind]
  const out: Record<string, number> = {}
  for (const p of def.params) {
    const raw = value[p.id]
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      throw new Error(`${def.label} ${p.label} must be a finite number`)
    }
    const clamped = Math.min(p.max, Math.max(p.min, raw))
    out[p.id] = p.step ? Math.round(clamped / p.step) * p.step : clamped
  }
  return out
}
