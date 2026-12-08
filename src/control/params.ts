// Label sources below are pure data modules (no three/DOM), keeping this
// registry importable from node tests and workers.
import { PATTERNS, PATTERN_LABEL } from '../machine/patterns'
import { CAMERA_MODES, CAMERA_MODE_LABEL } from '../camera/modes'
import { BACKGROUND_KINDS } from '../backgrounds/types'

export type ParamGroup = 'machine' | 'effects' | 'camera' | 'audio' | 'auto' | 'punch' | 'hud' | 'background'

export interface ParamDef {
  id: string
  label: string
  group: ParamGroup
  min: number
  max: number
  default: number
  step?: number
  /** Treated as on/off toggle in UI (min=0, max=1). */
  toggle?: boolean
  /** Named values for an integer param (index = value): the UI shows a
   *  select instead of a slider. MIDI/keys still drive the number. */
  choices?: readonly string[]
  scope: 'layer' | 'scene' | 'global'
  kind: 'continuous' | 'integer' | 'toggle'
  structural: boolean
  modulatable: boolean
  randomizable: boolean
}

/** Upper bound of simultaneously tracked HUD parts. hud.targets ranges over it
 *  and src/hud preallocates against it; it lives here (not in src/hud) so this
 *  registry keeps zero three/DOM imports. */
export const MAX_TRACKED = 8

const definitions: readonly Omit<ParamDef, 'scope' | 'kind' | 'structural' | 'modulatable' | 'randomizable'>[] = [
  // machine
  { id: 'machine.visible', label: 'Object On', group: 'machine', min: 0, max: 1, default: 1, toggle: true },
  // Index into machine/patterns.ts PATTERNS (machine, satellite, lattice, ...).
  { id: 'machine.pattern', label: 'Pattern', group: 'machine', min: 0, max: PATTERNS.length - 1, default: 0, step: 1, choices: PATTERNS.map((p) => PATTERN_LABEL[p]) },
  { id: 'machine.seed', label: 'Seed', group: 'machine', min: 0, max: 9999, default: 1, step: 1 },
  { id: 'machine.complexity', label: 'Complexity', group: 'machine', min: 0, max: 1, default: 0.6 },
  { id: 'machine.partCount', label: 'Parts', group: 'machine', min: 4, max: 120, default: 40, step: 1 },
  { id: 'machine.symmetry', label: 'Symmetry', group: 'machine', min: 1, max: 8, default: 2, step: 1 },
  { id: 'machine.scaleSpread', label: 'Scale Spread', group: 'machine', min: 0, max: 1, default: 0.5 },
  { id: 'machine.reactivity', label: 'Reactivity', group: 'machine', min: 0, max: 2, default: 1 },
  // Gantz-Graf motion: probability/intensity of onset-synced instantaneous
  // reconfiguration (parts snap between precomputed grammar poses).
  { id: 'machine.convulse', label: 'Convulse', group: 'machine', min: 0, max: 1, default: 0.6 },
  // Edge-wire overlay opacity on the dominant masses.
  { id: 'machine.wires', label: 'Wires', group: 'machine', min: 0, max: 1, default: 0.5 },
  { id: 'machine.spinX', label: 'Spin X (tilt)', group: 'machine', min: -1, max: 1, default: 0 },
  { id: 'machine.spinY', label: 'Spin Y (pan)', group: 'machine', min: -1, max: 1, default: 0 },
  { id: 'machine.spinZ', label: 'Spin Z (roll)', group: 'machine', min: -1, max: 1, default: 0 },
  // effects
  { id: 'effects.glitch', label: 'Glitch', group: 'effects', min: 0, max: 1, default: 0.3 },
  { id: 'effects.bloom', label: 'Bloom', group: 'effects', min: 0, max: 3, default: 0.7 },
  { id: 'effects.chroma', label: 'Chromatic Ab.', group: 'effects', min: 0, max: 1, default: 0.15 },
  { id: 'effects.grain', label: 'Grain', group: 'effects', min: 0, max: 1, default: 0.15 },
  { id: 'effects.vignette', label: 'Vignette', group: 'effects', min: 0, max: 1, default: 0.35 },
  { id: 'effects.scanline', label: 'Scanline', group: 'effects', min: 0, max: 1, default: 0.12 },
  // kick-band energy release — combine any of these
  { id: 'effects.kickRings', label: 'Kick Rings', group: 'effects', min: 0, max: 1, default: 1, toggle: true },
  { id: 'effects.kickParticles', label: 'Kick Particles', group: 'effects', min: 0, max: 1, default: 0, toggle: true },
  { id: 'effects.kickFlash', label: 'Kick Flash', group: 'effects', min: 0, max: 1, default: 1, toggle: true },
  { id: 'effects.empBeam', label: 'EMP Beam', group: 'effects', min: 0, max: 1, default: 1, toggle: true },
  // whole-object stretch glitch (violent vertical / horizontal elongation)
  { id: 'effects.stretchV', label: 'Stretch V', group: 'effects', min: 0, max: 1, default: 0 },
  { id: 'effects.stretchH', label: 'Stretch H', group: 'effects', min: 0, max: 1, default: 0 },
  // punch-in (hold zoom + fisheye)
  { id: 'punch.trigger', label: 'Punch', group: 'punch', min: 0, max: 1, default: 0 },
  { id: 'punch.strength', label: 'Punch Strength', group: 'punch', min: 0, max: 1, default: 1.0 },
  { id: 'punch.warp', label: 'Fisheye Warp', group: 'punch', min: 0, max: 1, default: 0.9 },
  { id: 'punch.attack', label: 'Punch Attack', group: 'punch', min: 0, max: 1, default: 0.08 },
  { id: 'punch.release', label: 'Punch Release', group: 'punch', min: 0, max: 1, default: 0.5 },
  // camera
  { id: 'camera.distance', label: 'Distance', group: 'camera', min: 2, max: 30, default: 11 },
  { id: 'camera.orbitSpeed', label: 'Orbit Speed', group: 'camera', min: -2, max: 2, default: 0.1 },
  { id: 'camera.shake', label: 'Shake', group: 'camera', min: 0, max: 1, default: 0.3 },
  { id: 'camera.fov', label: 'FOV', group: 'camera', min: 20, max: 120, default: 50, step: 1 },
  // Index into camera/modes.ts CAMERA_MODES (orbit, drift, top, low).
  { id: 'camera.mode', label: 'Cam Mode', group: 'camera', min: 0, max: CAMERA_MODES.length - 1, default: 0, step: 1, choices: CAMERA_MODES.map((m) => CAMERA_MODE_LABEL[m]) },
  { id: 'camera.height', label: 'Cam Height', group: 'camera', min: -1, max: 1, default: 0 },
  // audio
  { id: 'audio.gain', label: 'Input Gain', group: 'audio', min: 0, max: 4, default: 1 },
  { id: 'audio.onsetSense', label: 'Onset Sens.', group: 'audio', min: 0.5, max: 4, default: 1.5 },
  // hud (in-canvas measurement overlay — burned into recordings by design)
  { id: 'hud.visible', label: 'HUD', group: 'hud', min: 0, max: 1, default: 1, toggle: true },
  { id: 'hud.opacity', label: 'HUD Opacity', group: 'hud', min: 0, max: 1, default: 0.8 },
  { id: 'hud.targets', label: 'HUD Targets', group: 'hud', min: 0, max: MAX_TRACKED, default: 5, step: 1 },
  { id: 'hud.recBurnIn', label: 'REC Burn-in', group: 'hud', min: 0, max: 1, default: 1, toggle: true },
  // background (procedural kinds; numeric so MIDI/keys can live-switch)
  { id: 'background.kind', label: 'BG Kind', group: 'background', min: 0, max: BACKGROUND_KINDS.length - 1, default: 0, step: 1, choices: BACKGROUND_KINDS },
  { id: 'background.density', label: 'BG Density', group: 'background', min: 0, max: 1, default: 0.5 },
  { id: 'background.speed', label: 'BG Speed', group: 'background', min: 0, max: 2, default: 0.4 },
  { id: 'background.depth', label: 'BG Depth', group: 'background', min: 0, max: 1, default: 0.5 },
  { id: 'background.scale', label: 'BG Scale', group: 'background', min: 0.1, max: 4, default: 1 },
  // auto (motion assist routes)
  { id: 'auto.master', label: 'Motion', group: 'auto', min: 0, max: 1, default: 0, toggle: true },
  { id: 'auto.machine', label: 'Auto Machine', group: 'auto', min: 0, max: 1, default: 1, toggle: true },
  { id: 'auto.effects', label: 'Auto Effects', group: 'auto', min: 0, max: 1, default: 1, toggle: true },
  { id: 'auto.camera', label: 'Auto Camera', group: 'auto', min: 0, max: 1, default: 1, toggle: true },
  // variation assist (structural, bar-quantized)
  { id: 'auto.variation', label: 'Variation', group: 'auto', min: 0, max: 1, default: 0, toggle: true },
  { id: 'auto.variationBars', label: 'Var Bars', group: 'auto', min: 1, max: 32, default: 8, step: 1 },
  // auto director (scene progression)
  { id: 'auto.director', label: 'Director', group: 'auto', min: 0, max: 1, default: 0, toggle: true },
  { id: 'auto.directorBars', label: 'Dwell Bars', group: 'auto', min: 1, max: 64, default: 16, step: 1 },
]

const STRUCTURAL_IDS: Record<string, true> = {
  'machine.pattern': true, 'machine.seed': true, 'machine.complexity': true,
  'machine.partCount': true, 'machine.symmetry': true, 'machine.scaleSpread': true,
}

export const PARAMS: readonly ParamDef[] = definitions.map((def) => {
  // Input configuration and momentary performance controls never belong to a scene.
  // Automation + input + recording config are performance state: a scene
  // commit (applySceneValues) must never switch your assists off.
  const global = def.group === 'audio' || def.group === 'auto'
    || def.id === 'hud.recBurnIn' || def.id === 'punch.trigger'
  const scope = global ? 'global' : def.group === 'machine' ? 'layer' : 'scene'
  const kind = def.toggle ? 'toggle' : def.step === 1 ? 'integer' : 'continuous'
  const structural = STRUCTURAL_IDS[def.id] === true
  return {
    ...def, scope, kind, structural,
    modulatable: !global && !structural && kind === 'continuous',
    randomizable: !global && def.group !== 'auto',
  }
})

export const SCENE_PARAMS = PARAMS.filter((def) => def.scope !== 'global')

export function normalizeParamValue(def: ParamDef, value: number): number {
  if (!Number.isFinite(value)) throw new Error(`${def.label} must be a finite number`)
  const clamped = Math.min(def.max, Math.max(def.min, value))
  if (def.toggle) return clamped > 0.5 ? 1 : 0
  return def.step ? Math.min(def.max, Math.max(def.min, Math.round(clamped / def.step) * def.step)) : clamped
}

const byId = new Map(PARAMS.map((p) => [p.id, p]))

export function getParam(id: string): ParamDef {
  const def = byId.get(id)
  if (!def) throw new Error(`Unknown param: ${id}`)
  return def
}

/** Non-throwing lookup for ids from persisted external state (MIDI mappings
 *  can reference params removed in a later app version). */
export function findParam(id: string): ParamDef | undefined {
  return byId.get(id)
}

/** Value after one button press on a param: toggles flip, integer selectors
 *  (machine.pattern, background.kind) step forward and wrap, continuous
 *  params jump between their ends. */
export function nextPressValue(def: ParamDef, current: number): number {
  if (def.toggle) return current > 0.5 ? 0 : 1
  if (def.kind === 'integer') {
    const step = def.step ?? 1
    const next = Math.round(current) + step
    return next > def.max ? def.min : next
  }
  return current > (def.min + def.max) / 2 ? def.min : def.max
}

/** Map a normalized [0,1] value (e.g. MIDI CC) into the param's range. */
export function clamp01ToRange(p: ParamDef, v01: number): number {
  const v = Math.min(1, Math.max(0, v01))
  const raw = p.min + v * (p.max - p.min)
  return p.step ? Math.round(raw / p.step) * p.step : raw
}

/** Map a param-range value to normalized [0,1]. */
export function rangeTo01(p: ParamDef, v: number): number {
  return (Math.min(p.max, Math.max(p.min, v)) - p.min) / (p.max - p.min)
}
