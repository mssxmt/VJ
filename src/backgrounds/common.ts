// Shared helpers for the procedural background renderers: registry param
// resolution and the optional audio-response multiplier. Pure TS — safe to
// unit test in node.
import { audioFrame } from '../audio/frame'
import { BACKGROUND_PARAM_DEFS, type BackgroundProps } from './types'

/** Props handed to each per-kind renderer: registry params resolved to their
 * defaults, plus the two palette colors. */
export interface KindProps {
  density: number
  speed: number
  depth: number
  scale: number
  /** [primary, secondary] hex strings from the scene document. */
  colors: [string, string]
}

const DEFAULTS: Record<string, number> = Object.fromEntries(
  BACKGROUND_PARAM_DEFS.map((d) => [d.id, d.default]),
)

/** Fill missing params with the registry defaults (BACKGROUND_PARAM_DEFS). */
export function resolveKindProps(props: BackgroundProps): KindProps {
  return {
    density: props.params.density ?? DEFAULTS.density,
    speed: props.params.speed ?? DEFAULTS.speed,
    depth: props.params.depth ?? DEFAULTS.depth,
    scale: props.params.scale ?? DEFAULTS.scale,
    colors: props.colors,
  }
}

/** Subtle audio response for moving backgrounds (speed > 0 only): a gentle
 * onset-driven surge, capped so the background never upstages the object. */
export function audioBoost(speed: number): number {
  return speed > 0 ? 1 + audioFrame.onsetEnv * 0.18 : 1
}
