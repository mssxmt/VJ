// Deterministic scene randomization: variation / remix / new-world, driven by
// domain-split rng streams so adding a parameter to one domain never shifts
// another domain's draw. Pure — takes a scene document, returns a new one;
// the same (seed, mode, intensity, input) always yields the same document.
import * as THREE from 'three'
import { SCENE_PARAMS } from '../control/params'
import { BACKGROUND_KINDS } from '../backgrounds/types'
import { SECONDARY_LAYER_KINDS, defaultLayerParams, normalizeLayerParams } from '../visuals/registry'
import { createRng, hashString, pick } from '../lib/random'
import type { LockDomain, SceneDocument, SecondaryLayer } from './types'
import { PATTERN_LABEL, patternFromValue } from '../machine/patterns'
import { CAMERA_MODE_LABEL, cameraModeFromValue } from '../camera/modes'

export type RandomizeMode = 'variation' | 'remix' | 'newWorld'

/** Bump when the algorithm's output changes character (invalidates old seeds). */
export const RANDOMIZE_VERSION = 1

export const LOCK_DOMAINS: readonly LockDomain[] = [
  'object', 'motion', 'palette', 'background', 'lighting', 'fx', 'layers',
]

export interface RandomizeInput {
  scene: SceneDocument
  mode: RandomizeMode
  /** Base seed for the derived rng streams. */
  seed: number
}

export class AllDomainsLockedError extends Error {
  constructor() {
    super('No unlocked domains — unlock something to randomize')
  }
}

function domainRng(seed: number, mode: RandomizeMode, domain: string): () => number {
  return createRng(hashString(`v${RANDOMIZE_VERSION}:${mode}:${seed}:${domain}`))
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Continuous jitter around the current value; span scales with intensity. */
function jitter(rng: () => number, value: number, min: number, max: number, intensity: number): number {
  const span = (max - min) * 0.25 * intensity
  return clamp(value + (rng() * 2 - 1) * span, min, max)
}

function flipToggle(rng: () => number, current: number, intensity: number): number {
  return rng() < intensity * 0.35 ? 1 - current : current
}

function shiftColor(rng: () => number, hex: string, intensity: number, fullHue = false): string {
  const color = new THREE.Color(hex)
  const hsl = { h: 0, s: 0, l: 0 }
  color.getHSL(hsl)
  color.setHSL(
    (hsl.h + (fullHue ? rng() : (rng() * 2 - 1) * 0.12) * intensity + 1) % 1,
    clamp(hsl.s + (rng() * 2 - 1) * 0.2 * intensity, 0.05, 1),
    clamp(hsl.l + (rng() * 2 - 1) * 0.15 * intensity, 0.04, 0.92),
  )
  return `#${color.getHexString()}`
}

function newColor(rng: () => number): string {
  const color = new THREE.Color().setHSL(rng(), 0.3 + rng() * 0.6, 0.15 + rng() * 0.55)
  return `#${color.getHexString()}`
}

/** Domain classification for registry params. null = never randomized. */
function domainOf(id: string, group: string): LockDomain | null {
  if (group === 'background') return 'background'
  if (group === 'effects') return 'fx'
  // The framing mode is world identity like the pattern (re-picked by new
  // worlds only); distance/fov/orbit stay the performer's.
  if (id === 'camera.mode') return 'motion'
  if (group === 'machine') {
    if (id === 'machine.visible') return null
    if (id.startsWith('machine.spin')) return 'motion'
    return STRUCTURAL_OBJECT_PARAMS[id] === true ? 'object' : 'motion'
  }
  return null
}

const STRUCTURAL_OBJECT_PARAMS: Record<string, true> = {
  'machine.pattern': true, 'machine.seed': true, 'machine.complexity': true, 'machine.partCount': true,
  'machine.symmetry': true, 'machine.scaleSpread': true,
}

/** The unlocked set for a run: every domain locked → no-op error. */
function unlockedDomains(scene: SceneDocument): Set<LockDomain> {
  const locked = new Set(scene.randomization.lockedDomains)
  const unlocked = new Set(LOCK_DOMAINS.filter((domain) => !locked.has(domain)))
  if (unlocked.size === 0) throw new AllDomainsLockedError()
  return unlocked
}

function randomizeValues(
  scene: SceneDocument,
  mode: RandomizeMode,
  seed: number,
  unlocked: Set<LockDomain>,
): Record<string, number> {
  const intensity = scene.randomization.intensity
  const values: Record<string, number> = { ...scene.values }
  // One stream per domain so adding a param cannot shift other domains' draws.
  const streams = new Map<LockDomain, () => number>()
  const rng = (domain: LockDomain) => {
    let stream = streams.get(domain)
    if (!stream) {
      stream = domainRng(seed, mode, domain)
      streams.set(domain, stream)
    }
    return stream
  }
  for (const def of SCENE_PARAMS) {
    const domain = domainOf(def.id, def.group)
    if (!domain || !unlocked.has(domain)) continue
    const stream = rng(domain)
    const current = values[def.id]
    if (def.id === 'machine.pattern' || def.id === 'camera.mode') {
      // The construction grammar and the framing ARE the world's structure:
      // only a new world re-picks them. Own streams so the picks never shift
      // other draws in their domain.
      if (mode === 'newWorld') {
        values[def.id] = def.min + Math.floor(domainRng(seed, mode, def.id === 'machine.pattern' ? 'object:pattern' : 'motion:camera')() * (def.max - def.min + 1))
      }
      continue
    }
    if (def.kind === 'toggle') {
      values[def.id] = mode === 'variation' ? current : flipToggle(stream, current, intensity)
    } else if (def.kind === 'integer' || def.step) {
      const step = def.step ?? 1
      if (def.id === 'machine.seed') {
        // Seeds always re-roll (a variation that keeps the seed changes nothing).
        values[def.id] = def.min + Math.floor(rng('object')() * (def.max - def.min + 1))
      } else if (mode === 'variation') {
        // Discrete choices (background kind, part counts...) are world
        // structure — variation breathes around continuous values only.
        // machine.seed above is the one discrete value it does re-roll.
      } else if (rng(domain)() < intensity * 0.6) {
        values[def.id] = clamp(def.min + Math.round((stream() * (def.max - def.min)) / step) * step, def.min, def.max)
      } else {
        const jittered = jitter(stream, current, def.min, def.max, intensity * 0.5)
        values[def.id] = clamp(Math.round(jittered / step) * step, def.min, def.max)
      }
    } else if (mode === 'variation') {
      // Variation only breathes around the current value, never re-rolls.
      values[def.id] = jitter(stream, current, def.min, def.max, intensity * 0.6)
    } else {
      values[def.id] = stream() < intensity * 0.5
        ? clamp(def.min + stream() * (def.max - def.min), def.min, def.max)
        : jitter(stream, current, def.min, def.max, intensity)
    }
  }
  return values
}

function randomizeLayers(
  layers: SecondaryLayer[],
  mode: RandomizeMode,
  seed: number,
  unlocked: Set<LockDomain>,
): SecondaryLayer[] {
  if (!unlocked.has('layers')) return layers
  return layers.map((layer) => {
    const stream = domainRng(seed, mode, `layers:${layer.id}`)
    const kind = mode === 'variation' ? layer.kind : pick(stream, Object.keys(SECONDARY_LAYER_KINDS) as (keyof typeof SECONDARY_LAYER_KINDS)[])
    const params = mode === 'variation' && kind === layer.kind
      ? Object.fromEntries(SECONDARY_LAYER_KINDS[kind].params.map((p) => [
          p.id,
          p.structural ? layer.params[p.id] : jitter(stream, layer.params[p.id], p.min, p.max, 0.6),
        ]))
      : defaultLayerParams(kind)
    if (mode !== 'variation') {
      for (const p of SECONDARY_LAYER_KINDS[kind].params) {
        if (p.structural) continue
        params[p.id] = stream() < 0.5 ? p.min + stream() * (p.max - p.min) : jitter(stream, params[p.id], p.min, p.max, 1)
      }
    }
    return {
      ...layer,
      kind,
      seed: mode === 'variation' && kind === layer.kind
        ? layer.seed
        : Math.floor(stream() * 10000),
      material: mode === 'variation' ? layer.material : pick(stream, ['chrome', 'matte', 'emissive', 'wire'] as const),
      params: normalizeLayerParams(kind, params),
    }
  })
}

function randomizeLook(
  scene: SceneDocument,
  mode: RandomizeMode,
  seed: number,
  unlocked: Set<LockDomain>,
): Pick<SceneDocument, 'palette' | 'lighting' | 'background'> {
  const intensity = scene.randomization.intensity
  const palette = { ...scene.palette }
  const lighting = { ...scene.lighting }
  const background = { colors: [...scene.background.colors] as [string, string], assetId: scene.background.assetId }
  // Variation preserves the world look by definition: palette, lighting and
  // background colors only move in remix / new-world.
  if (mode === 'variation') return { palette, lighting, background }
  if (unlocked.has('palette')) {
    const stream = domainRng(seed, mode, 'palette-look')
    if (mode === 'newWorld') {
      palette.main = newColor(stream)
      palette.accent = newColor(stream)
      palette.emission = newColor(stream)
    } else {
      palette.main = shiftColor(stream, palette.main, intensity)
      palette.accent = shiftColor(stream, palette.accent, intensity)
      palette.emission = shiftColor(stream, palette.emission, intensity * 0.7)
    }
  }
  if (unlocked.has('lighting')) {
    const stream = domainRng(seed, mode, 'lighting-look')
    lighting.keyIntensity = jitter(stream, lighting.keyIntensity, 0, 20, intensity)
    lighting.fillIntensity = jitter(stream, lighting.fillIntensity, 0, 20, intensity)
    lighting.ambient = jitter(stream, lighting.ambient, 0, 20, intensity * 0.5)
    lighting.envIntensity = jitter(stream, lighting.envIntensity, 0, 20, intensity * 0.5)
    if (mode === 'newWorld') {
      lighting.keyColor = newColor(stream)
      lighting.fillColor = newColor(stream)
    }
  }
  if (unlocked.has('background')) {
    const stream = domainRng(seed, mode, 'background-look')
    if (mode === 'newWorld') {
      background.colors = [newColor(stream), newColor(stream)]
    } else {
      background.colors = [
        shiftColor(stream, background.colors[0], intensity),
        shiftColor(stream, background.colors[1], intensity),
      ]
    }
  }
  return { palette, lighting, background }
}

/** Produce one randomized variant. Pure; deterministic per (seed, mode, input). */
export function randomizeScene({ scene, mode, seed }: RandomizeInput): SceneDocument {
  const unlocked = unlockedDomains(scene)
  const intensity = scene.randomization.intensity
  if (intensity <= 0) return scene
  const look = randomizeLook(scene, mode, seed, unlocked)
  return {
    ...scene,
    values: randomizeValues(scene, mode, seed, unlocked),
    layers: randomizeLayers(scene.layers, mode, seed, unlocked),
    ...look,
  }
}

export interface SceneCandidate {
  seed: number
  scene: SceneDocument
}

/** Generate N candidates from a base scene; candidate i uses seed+i. */
export function generateCandidates(base: SceneDocument, mode: RandomizeMode, seed: number, count = 8): SceneCandidate[] {
  return Array.from({ length: count }, (_, index) => {
    const candidateSeed = (seed + index) >>> 0
    return { seed: candidateSeed, scene: randomizeScene({ scene: base, mode, seed: candidateSeed }) }
  })
}

/** Compact human summary of what a candidate changed (tray chip text). */
export function candidateSummary(base: SceneDocument, candidate: SceneDocument): string {
  const parts: string[] = [`seed ${candidate.values['machine.seed']}`]
  if (base.values['machine.pattern'] !== candidate.values['machine.pattern']) {
    parts.unshift(PATTERN_LABEL[patternFromValue(candidate.values['machine.pattern'])])
  }
  if (base.values['camera.mode'] !== candidate.values['camera.mode']) {
    parts.push(`${CAMERA_MODE_LABEL[cameraModeFromValue(candidate.values['camera.mode'])].toLowerCase()} cam`)
  }
  if (base.values['background.kind'] !== candidate.values['background.kind']) {
    parts.push(`${BACKGROUND_KINDS[Math.round(candidate.values['background.kind'])]} bg`)
  }
  if (base.palette.main !== candidate.palette.main) parts.push('palette')
  if (candidate.layers.length > 0) parts.push(candidate.layers.map((l) => l.kind).join('+'))
  return parts.join(' · ')
}
