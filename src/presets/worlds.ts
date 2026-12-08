// The built-in worldviews: palette + lighting + background + object grammar
// + secondary layer + camera framing. Pure data — scenes.ts composes them with
// role modifiers into the presets. Append only: a world's index is part of
// its preset scene ids, which pads and setlists store.
import type { Palette } from '../visuals/types'
import type { LightingConfig } from '../scenes/types'
import type { SecondaryLayerKind } from '../visuals/registry'

export interface WorldDef {
  id: string
  name: string
  palette: Palette
  lighting: LightingConfig
  /** background.kind numeric value. */
  backgroundKind: number
  backgroundColors: [string, string]
  /** Base object seed per world so silhouettes differ. */
  seed: number
  /** machine.pattern index (machine/patterns.ts PATTERNS). */
  pattern: number
  /** machine.partCount for the groove role (roles scale from it). Grid-like
   *  grammars need ~100 parts before they read as a structure. */
  partCount: number
  /** machine.symmetry (copies; ring-mode grammars stand them in a circle). */
  symmetry: number
  /** camera.mode index (camera/modes.ts CAMERA_MODES) and camera.height. */
  camera: number
  cameraHeight: number
  /** Secondary layer blueprint (null = primary object only). */
  layer: { kind: SecondaryLayerKind; params: Record<string, number>; material: 'chrome' | 'matte' | 'emissive' | 'wire'; position: [number, number, number]; scale: [number, number, number] } | null
}

const baseLighting: LightingConfig = {
  keyColor: '#ffffff', keyIntensity: 3.5, fillColor: '#ffffff',
  fillIntensity: 1, ambient: 0.4, envIntensity: 0.45,
}

export const WORLDS: readonly WorldDef[] = [
  {
    id: 'industrial-relic', name: 'Industrial Relic',
    palette: { main: '#3c4147', accent: '#26292e', emission: '#9fd8ff' },
    lighting: { ...baseLighting, keyIntensity: 4.2, ambient: 0.3 },
    backgroundKind: 2, backgroundColors: ['#05070a', '#0d1218'], seed: 1103, pattern: 0, partCount: 48, symmetry: 2, camera: 0, cameraHeight: 0,
    layer: { kind: 'primitives', params: { count: 48, size: 0.8, spread: 9, arrangement: 2, jitter: 0.35, spin: 0.08, pulse: 0.5 }, material: 'matte', position: [0, -2.5, -3], scale: [1, 1, 1] },
  },
  {
    id: 'mercury-garden', name: 'Mercury Garden',
    palette: { main: '#b9c2cc', accent: '#6e7681', emission: '#d9baff' },
    lighting: { ...baseLighting, keyIntensity: 3.2, ambient: 0.55, envIntensity: 0.7 },
    backgroundKind: 4, backgroundColors: ['#0a0812', '#241a38'], seed: 2244, pattern: 1, partCount: 40, symmetry: 2, camera: 1, cameraHeight: 0.1,
    layer: { kind: 'conduits', params: { runs: 7, length: 6, bundle: 3, bore: 0.06, spread: 14, valves: 0.4, pulse: 0.6, speed: 1 }, material: 'chrome', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  {
    id: 'neon-architecture', name: 'Neon Architecture',
    palette: { main: '#2a1038', accent: '#120520', emission: '#ff4fd8' },
    lighting: { ...baseLighting, keyColor: '#ff4fd8', keyIntensity: 3.8, fillIntensity: 1.4 },
    backgroundKind: 3, backgroundColors: ['#06000a', '#1d0733'], seed: 3310, pattern: 8, partCount: 100, symmetry: 1, camera: 3, cameraHeight: 0,
    layer: { kind: 'spectrum', params: { bars: 48, layout: 0, radius: 5.5, height: 2.2, width: 0.08, spin: 0.12 }, material: 'emissive', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  {
    id: 'deep-sea', name: 'Deep Sea',
    palette: { main: '#0e2b33', accent: '#071a20', emission: '#5fe8d0' },
    lighting: { ...baseLighting, keyColor: '#9fffe8', keyIntensity: 3.6, ambient: 0.8, envIntensity: 0.5 },
    backgroundKind: 1, backgroundColors: ['#02090e', '#0a3346'], seed: 4420, pattern: 6, partCount: 72, symmetry: 2, camera: 1, cameraHeight: -0.2,
    layer: { kind: 'swarm', params: { count: 2200, size: 0.05, spread: 14, speed: 0.35, orbit: 0.75, burst: 0.3 }, material: 'emissive', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  {
    id: 'crystal-ritual', name: 'Crystal Ritual',
    palette: { main: '#4a3407', accent: '#241a03', emission: '#ffd76b' },
    lighting: { ...baseLighting, keyColor: '#ffe9b0', keyIntensity: 4.6, ambient: 0.25 },
    backgroundKind: 1, backgroundColors: ['#0d0800', '#2b1e06'], seed: 5507, pattern: 3, partCount: 56, symmetry: 2, camera: 0, cameraHeight: 0.3,
    layer: { kind: 'rings', params: { count: 14, radius: 6, spread: 0.6, tilt: 0.25, speed: 0.3, react: 0.7 }, material: 'chrome', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  {
    id: 'ink-void', name: 'Ink Void',
    palette: { main: '#101012', accent: '#050506', emission: '#f2ead8' },
    lighting: { ...baseLighting, keyIntensity: 2.8, ambient: 0.5, envIntensity: 0.55 },
    backgroundKind: 4, backgroundColors: ['#000000', '#17171b'], seed: 6610, pattern: 5, partCount: 60, symmetry: 2, camera: 3, cameraHeight: 0,
    layer: { kind: 'conduits', params: { runs: 4, length: 8, bundle: 2, bore: 0.05, spread: 14, valves: 0.2, pulse: 0.35, speed: 0.5 }, material: 'wire', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  {
    id: 'solar-dust', name: 'Solar Dust',
    palette: { main: '#5c2405', accent: '#331502', emission: '#ffb347' },
    lighting: { ...baseLighting, keyColor: '#ffd9a0', keyIntensity: 5, fillIntensity: 1.2, ambient: 0.35 },
    backgroundKind: 5, backgroundColors: ['#0a0400', '#241203'], seed: 7713, pattern: 4, partCount: 64, symmetry: 1, camera: 2, cameraHeight: 0,
    layer: { kind: 'swarm', params: { count: 3000, size: 0.04, spread: 18, speed: 0.6, orbit: 0.5, burst: 0.7 }, material: 'emissive', position: [0, 0, -2], scale: [1, 1, 1] },
  },
  {
    id: 'signal-ritual', name: 'Signal Ritual',
    palette: { main: '#0c1410', accent: '#050a07', emission: '#54ff9f' },
    lighting: { ...baseLighting, keyColor: '#b6ffdd', keyIntensity: 3, ambient: 0.45 },
    backgroundKind: 2, backgroundColors: ['#000402', '#04140b'], seed: 8821, pattern: 7, partCount: 110, symmetry: 1, camera: 3, cameraHeight: -0.1,
    layer: { kind: 'terrain', params: { detail: 64, size: 34, height: 2, speed: 1, rough: 0.45 }, material: 'wire', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  // Cool worlds (ice-grey / graphite, per the output-layer design language).
  {
    // Not "Station": a library search for the Station object would list this
    // Stack world too.
    id: 'polar-array', name: 'Polar Array',
    palette: { main: '#3a4148', accent: '#1c2126', emission: '#cfe6f5' },
    lighting: { ...baseLighting, keyColor: '#e6f2ff', keyIntensity: 3.6, ambient: 0.35, envIntensity: 0.55 },
    backgroundKind: 0, backgroundColors: ['#020305', '#0b1016'], seed: 9137, pattern: 5, partCount: 64, symmetry: 3, camera: 0, cameraHeight: 0.2,
    layer: { kind: 'spectrum', params: { bars: 64, layout: 2, radius: 9, height: 3, width: 0.12, spin: 0 }, material: 'matte', position: [0, 0, -6], scale: [1, 1, 1] },
  },
  {
    id: 'cold-orbit', name: 'Cold Orbit',
    palette: { main: '#2c333b', accent: '#161b21', emission: '#a9c8e8' },
    lighting: { ...baseLighting, keyColor: '#d6e6ff', keyIntensity: 3.4, ambient: 0.3, envIntensity: 0.6 },
    backgroundKind: 5, backgroundColors: ['#000002', '#060a12'], seed: 1029, pattern: 0, partCount: 56, symmetry: 2, camera: 2, cameraHeight: 0,
    layer: { kind: 'rings', params: { count: 9, radius: 7, spread: 0.7, tilt: 0.6, speed: 0.6, react: 0.6 }, material: 'chrome', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  {
    id: 'graphite-spine', name: 'Graphite Spine',
    palette: { main: '#24282d', accent: '#121417', emission: '#dce8f2' },
    lighting: { ...baseLighting, keyIntensity: 4, ambient: 0.55, envIntensity: 0.65 },
    backgroundKind: 1, backgroundColors: ['#010203', '#0d1117'], seed: 2391, pattern: 6, partCount: 80, symmetry: 2, camera: 3, cameraHeight: 0.15,
    // The station's hanging modules and lowered wings reach below the default
    // floor; ridges rising through them read as a clipping fault.
    layer: { kind: 'terrain', params: { detail: 56, size: 30, height: 1.4, speed: 0.5, rough: 0.7 }, material: 'wire', position: [0, -1.6, 0], scale: [1, 1, 1] },
  },
  {
    id: 'ice-lattice', name: 'Ice Lattice',
    palette: { main: '#5d6b78', accent: '#2b343d', emission: '#bfe3ff' },
    lighting: { ...baseLighting, keyColor: '#eaf4ff', keyIntensity: 3.2, ambient: 0.45, envIntensity: 0.7 },
    backgroundKind: 4, backgroundColors: ['#02040a', '#0c1626'], seed: 3517, pattern: 2, partCount: 104, symmetry: 1, camera: 1, cameraHeight: 0.1,
    layer: { kind: 'spectrum', params: { bars: 64, layout: 1, radius: 6, height: 2, width: 0.06, spin: 0.08 }, material: 'emissive', position: [0, -0.5, 0], scale: [1, 1, 1] },
  },
  // Second worlds, so every object owns two (16 presets, one pad bank). Each
  // turns its object's first world around: other layer, camera, background.
  {
    id: 'dark-relay', name: 'Dark Relay',
    palette: { main: '#262c33', accent: '#101317', emission: '#eef4fa' },
    lighting: { ...baseLighting, keyIntensity: 4.4, fillIntensity: 0.5, ambient: 0.2, envIntensity: 0.6 },
    backgroundKind: 5, backgroundColors: ['#000001', '#05080d'], seed: 4651, pattern: 1, partCount: 48, symmetry: 1, camera: 2, cameraHeight: 0,
    layer: { kind: 'rings', params: { count: 4, radius: 10, spread: 0.3, tilt: 0.85, speed: 0.2, react: 0.4 }, material: 'wire', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  {
    id: 'glass-scaffold', name: 'Glass Scaffold',
    palette: { main: '#1f2b2e', accent: '#0d1416', emission: '#a8ffd6' },
    lighting: { ...baseLighting, keyColor: '#e8fff4', keyIntensity: 3.4, ambient: 0.4, envIntensity: 0.75 },
    backgroundKind: 0, backgroundColors: ['#010304', '#081210'], seed: 5733, pattern: 2, partCount: 100, symmetry: 2, camera: 0, cameraHeight: 0.3,
    layer: { kind: 'terrain', params: { detail: 24, size: 60, height: 0.8, speed: 0.3, rough: 0.3 }, material: 'wire', position: [0, -5, 0], scale: [1, 1, 1] },
  },
  {
    id: 'violet-fracture', name: 'Violet Fracture',
    palette: { main: '#1e1a2e', accent: '#0c0a16', emission: '#9d8cff' },
    lighting: { ...baseLighting, keyColor: '#e4dcff', keyIntensity: 4, ambient: 0.3, envIntensity: 0.6 },
    backgroundKind: 3, backgroundColors: ['#030208', '#120c24'], seed: 6853, pattern: 3, partCount: 60, symmetry: 3, camera: 1, cameraHeight: 0.15,
    layer: { kind: 'primitives', params: { count: 40, size: 0.25, spread: 14, arrangement: 0, jitter: 0.5, spin: 0.25, pulse: 0.7 }, material: 'chrome', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  {
    id: 'cryo-core', name: 'Cryo Core',
    palette: { main: '#16252e', accent: '#0a1318', emission: '#62e6ff' },
    lighting: { ...baseLighting, keyColor: '#d4f6ff', keyIntensity: 3.6, ambient: 0.4, envIntensity: 0.6 },
    backgroundKind: 2, backgroundColors: ['#00050a', '#06161f'], seed: 7967, pattern: 4, partCount: 70, symmetry: 2, camera: 1, cameraHeight: -0.1,
    layer: { kind: 'conduits', params: { runs: 9, length: 5, bundle: 2, bore: 0.08, spread: 16, valves: 0.6, pulse: 0.7, speed: 1.4 }, material: 'chrome', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  {
    id: 'bare-metal', name: 'Bare Metal',
    palette: { main: '#8e99a3', accent: '#4a535c', emission: '#f4f8fb' },
    lighting: { ...baseLighting, keyIntensity: 3, fillIntensity: 0.8, ambient: 0.3, envIntensity: 0.5 },
    backgroundKind: 0, backgroundColors: ['#000000', '#0a0c0e'], seed: 8088, pattern: 7, partCount: 96, symmetry: 2, camera: 2, cameraHeight: 0,
    layer: { kind: 'primitives', params: { count: 36, size: 0.5, spread: 14, arrangement: 1, jitter: 0.3, spin: 0.05, pulse: 0.3 }, material: 'matte', position: [0, -1, 0], scale: [1, 1, 1] },
  },
  {
    id: 'cherenkov', name: 'Cherenkov',
    palette: { main: '#0f1a2e', accent: '#2a5fbf', emission: '#4f9dff' },
    lighting: { ...baseLighting, keyColor: '#bcd8ff', keyIntensity: 3.6, fillIntensity: 1.2, ambient: 0.35, envIntensity: 0.55 },
    backgroundKind: 3, backgroundColors: ['#00020a', '#061230'], seed: 9281, pattern: 8, partCount: 100, symmetry: 1, camera: 2, cameraHeight: 0,
    layer: { kind: 'swarm', params: { count: 3000, size: 0.07, spread: 10, speed: 1.2, orbit: 0.95, burst: 0.5 }, material: 'emissive', position: [0, 0, 0], scale: [1, 1, 1] },
  },
]
