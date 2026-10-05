// Visual layer contracts shared by the family renderers, the registry and
// the scene schema. Pure types — no three/react imports, node-test safe.

export type MaterialPreset = 'chrome' | 'matte' | 'emissive' | 'wire'

export interface Palette {
  /** Primary surface tint (dark tints read as tinted chrome). */
  main: string
  /** Secondary/accent surface tint. */
  accent: string
  /** Emissive glow color. */
  emission: string
}

export const DEFAULT_PALETTE: Palette = {
  main: '#464b52',
  accent: '#33373d',
  emission: '#cfe8ff',
}

export interface LayerVisualProps {
  seed: number
  /** Per-kind parameters from src/visuals/registry.ts. */
  params: Record<string, number>
  palette: Palette
  material: MaterialPreset
  /** Audio-reactivity scale (0..2) applied on top of the family's response. */
  reactivity: number
}
