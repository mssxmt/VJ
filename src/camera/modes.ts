// Camera framing modes. Pure math (no three/react) so the deck rig and tests
// share one definition. Theta (azimuth) is integrated by the rig; a mode
// decides elevation, radius breathing, look-at target and how fast theta runs.

export const CAMERA_MODES = ['orbit', 'drift', 'top', 'low'] as const
export type CameraMode = (typeof CAMERA_MODES)[number]

export const CAMERA_MODE_LABEL: Record<CameraMode, string> = {
  orbit: 'Orbit',
  drift: 'Drift',
  top: 'Top',
  low: 'Low',
}

export function cameraModeFromValue(value: number): CameraMode {
  const i = Number.isFinite(value) ? Math.round(value) : 0
  return CAMERA_MODES[Math.min(CAMERA_MODES.length - 1, Math.max(0, i))]
}

/** rad/s per unit of camera.orbitSpeed: the pace the rig first had through
 *  OrbitControls' autoRotate at 60 fps (orbitSpeed*10*2pi/60). Every mode on
 *  both decks integrates it over dt, so a crossfade never blends two cameras
 *  spinning at different rates. */
export const ORBIT_RATE = (10 * 2 * Math.PI) / 60

export interface CameraPose {
  /** Polar angle from +Y (0 = straight down onto the object). */
  phi: number
  radiusScale: number
  target: readonly [number, number, number]
  /** Multiplier on the azimuth rate. */
  thetaRate: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Pose for a programmatic camera at time t (seconds). height (-1..1) lifts
 *  the camera: positive looks down more, negative looks up more. */
export function cameraPose(mode: CameraMode, t: number, height: number): CameraPose {
  const h = clamp(Number.isFinite(height) ? height : 0, -1, 1)
  switch (mode) {
    case 'drift':
      // Slow incommensurate sines: never repeats within a set, never jerks.
      return {
        phi: clamp(1.05 - h * 0.45 + 0.26 * Math.sin(t * 0.11) + 0.09 * Math.sin(t * 0.37 + 1), 0.3, 1.5),
        radiusScale: 1 + 0.12 * Math.sin(t * 0.07 + 2),
        target: [0.45 * Math.sin(t * 0.09), 0.3 * Math.sin(t * 0.05 + 0.5), 0.45 * Math.cos(t * 0.06)],
        thetaRate: 0.6,
      }
    case 'top':
      // Plan view. Never exactly 0: lookAt with up=+Y degenerates at the pole.
      return {
        phi: clamp(0.14 + 0.05 * Math.sin(t * 0.13) - h * 0.08, 0.06, 0.4),
        radiusScale: 1.15,
        target: [0, 0, 0],
        thetaRate: 0.5,
      }
    case 'low':
      // Near the horizon looking slightly up at a raised target: monumental.
      return {
        phi: clamp(1.42 - h * 0.25, 1.15, 1.55),
        radiusScale: 0.85,
        target: [0, 0.8, 0],
        thetaRate: 0.8,
      }
    case 'orbit':
    default:
      return { phi: clamp(1.05 - h * 0.5, 0.2, 1.5), radiusScale: 1, target: [0, 0, 0], thetaRate: 1 }
  }
}
