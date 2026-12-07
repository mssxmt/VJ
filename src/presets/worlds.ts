// The eight built-in worldviews: palette + lighting + background direction.
// Pure data — scenes.ts composes them with role modifiers into the 64 presets.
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
  /** Base machine/organism seed per world so silhouettes differ. */
  seed: number
  /** machine.pattern index (machine/patterns.ts PATTERNS). */
  pattern: number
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
    backgroundKind: 2, backgroundColors: ['#05070a', '#0d1218'], seed: 1103, pattern: 0,
    layer: { kind: 'primitives', params: { count: 48, size: 0.8, spread: 9, arrangement: 2, jitter: 0.35, spin: 0.08, pulse: 0.5 }, material: 'matte', position: [0, -2.5, -3], scale: [1, 1, 1] },
  },
  {
    id: 'mercury-garden', name: 'Mercury Garden',
    palette: { main: '#b9c2cc', accent: '#6e7681', emission: '#d9baff' },
    lighting: { ...baseLighting, keyIntensity: 3.2, ambient: 0.55, envIntensity: 0.7 },
    backgroundKind: 4, backgroundColors: ['#0a0812', '#241a38'], seed: 2244, pattern: 1,
    layer: { kind: 'ribbons', params: { strands: 10, length: 22, width: 0.1, curl: 1.1, twist: 1.6, speed: 0.4, shimmer: 0.6 }, material: 'chrome', position: [0, 0, -4], scale: [1.4, 1.4, 1.4] },
  },
  {
    id: 'neon-architecture', name: 'Neon Architecture',
    palette: { main: '#2a1038', accent: '#120520', emission: '#ff4fd8' },
    lighting: { ...baseLighting, keyColor: '#ff4fd8', keyIntensity: 3.8, fillIntensity: 1.4 },
    backgroundKind: 3, backgroundColors: ['#06000a', '#1d0733'], seed: 3310, pattern: 0,
    layer: { kind: 'primitives', params: { count: 80, size: 0.7, spread: 7, arrangement: 1, jitter: 0.15, spin: 0.25, pulse: 0.65 }, material: 'emissive', position: [0, 0, -2], scale: [1, 1, 1] },
  },
  {
    id: 'deep-sea', name: 'Deep Sea',
    palette: { main: '#0e2b33', accent: '#071a20', emission: '#5fe8d0' },
    lighting: { ...baseLighting, keyColor: '#9fffe8', keyIntensity: 2.4, ambient: 0.6, envIntensity: 0.35 },
    backgroundKind: 1, backgroundColors: ['#02090e', '#0a3346'], seed: 4420, pattern: 1,
    layer: { kind: 'swarm', params: { count: 2200, size: 0.05, spread: 14, speed: 0.35, orbit: 0.75, burst: 0.3 }, material: 'emissive', position: [0, 0, 0], scale: [1, 1, 1] },
  },
  {
    id: 'crystal-ritual', name: 'Crystal Ritual',
    palette: { main: '#4a3407', accent: '#241a03', emission: '#ffd76b' },
    lighting: { ...baseLighting, keyColor: '#ffe9b0', keyIntensity: 4.6, ambient: 0.25 },
    backgroundKind: 1, backgroundColors: ['#0d0800', '#2b1e06'], seed: 5507, pattern: 0,
    layer: { kind: 'primitives', params: { count: 24, size: 1.6, spread: 6, arrangement: 1, jitter: 0.05, spin: -0.12, pulse: 0.35 }, material: 'chrome', position: [0, 0, -1], scale: [1.2, 1.2, 1.2] },
  },
  {
    id: 'ink-void', name: 'Ink Void',
    palette: { main: '#101012', accent: '#050506', emission: '#f2ead8' },
    lighting: { ...baseLighting, keyIntensity: 2.8, ambient: 0.5, envIntensity: 0.55 },
    backgroundKind: 4, backgroundColors: ['#000000', '#17171b'], seed: 6610, pattern: 1,
    layer: { kind: 'ribbons', params: { strands: 5, length: 30, width: 0.16, curl: 0.5, twist: 0.4, speed: 0.2, shimmer: 0.25 }, material: 'wire', position: [0, 0, -5], scale: [1.8, 1.8, 1.8] },
  },
  {
    id: 'solar-dust', name: 'Solar Dust',
    palette: { main: '#5c2405', accent: '#331502', emission: '#ffb347' },
    lighting: { ...baseLighting, keyColor: '#ffd9a0', keyIntensity: 5, fillIntensity: 1.2, ambient: 0.35 },
    backgroundKind: 5, backgroundColors: ['#0a0400', '#241203'], seed: 7713, pattern: 0,
    layer: { kind: 'swarm', params: { count: 3000, size: 0.04, spread: 18, speed: 0.6, orbit: 0.5, burst: 0.7 }, material: 'emissive', position: [0, 0, -2], scale: [1, 1, 1] },
  },
  {
    id: 'signal-ritual', name: 'Signal Ritual',
    palette: { main: '#0c1410', accent: '#050a07', emission: '#54ff9f' },
    lighting: { ...baseLighting, keyColor: '#b6ffdd', keyIntensity: 3, ambient: 0.45 },
    backgroundKind: 2, backgroundColors: ['#000402', '#04140b'], seed: 8821, pattern: 0,
    layer: { kind: 'primitives', params: { count: 64, size: 0.9, spread: 10, arrangement: 2, jitter: 0.0, spin: 0.15, pulse: 0.8 }, material: 'wire', position: [0, -2, -4], scale: [1, 1, 1] },
  },
]
