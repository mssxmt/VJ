// Scene memory: the last on-air state (values + look) of every scene that
// left the program with live tweaks. Kept apart from the saved documents so
// read-only presets remember too, and so Save / Reset stay explicit: a
// recalled scene is the saved document with its live fields overlaid.
import { lookOf } from './look'
import { parseScene } from './schema'
import type { LightingConfig, SceneDocument, SecondaryLayer } from './types'
import type { Palette } from '../visuals/types'

export type SceneMemory = Readonly<Record<string, SceneDocument>>

/** The live look as the renderer holds it (look store shape). */
export interface LiveLook {
  palette: Palette
  lighting: LightingConfig
  bgColors: [string, string]
  bgAssetId: string | null
  layers: SecondaryLayer[]
}

export const MEMORY_FORMAT_VERSION = 1

/** `saved` as it is playing right now. */
export function liveVariant(saved: SceneDocument, values: Record<string, number>, look: LiveLook): SceneDocument {
  return {
    ...saved,
    values: { ...values },
    palette: { ...look.palette },
    lighting: { ...look.lighting },
    background: { ...saved.background, colors: [...look.bgColors] as [string, string], assetId: look.bgAssetId },
    layers: look.layers.map((layer) => ({ ...layer, params: { ...layer.params } })),
  }
}

/** Same picture: equal values and look (names, tags and macros do not count). */
export function sameLiveState(a: SceneDocument, b: SceneDocument): boolean {
  const ids = Object.keys(a.values)
  return ids.length === Object.keys(b.values).length
    && ids.every((id) => a.values[id] === b.values[id])
    && JSON.stringify(lookOf(a)) === JSON.stringify(lookOf(b))
}

/** The scene as it should come back on air. Returns `saved` itself when
 *  nothing is remembered. */
export function recallFrom(memory: SceneMemory, saved: SceneDocument): SceneDocument {
  const remembered = memory[saved.id]
  if (!remembered) return saved
  return {
    ...saved,
    values: { ...remembered.values },
    palette: { ...remembered.palette },
    lighting: { ...remembered.lighting },
    background: { ...remembered.background },
    layers: remembered.layers.map((layer) => ({ ...layer, params: { ...layer.params } })),
  }
}

export function serializeMemory(memory: SceneMemory): { version: number; scenes: SceneDocument[] } {
  return { version: MEMORY_FORMAT_VERSION, scenes: Object.values(memory) }
}

/** Stored memory is a convenience, not a document: entries for scenes that
 *  no longer exist, or that fail validation, are dropped instead of failing
 *  the library load. */
export function parseMemory(raw: unknown, exists: (id: string) => boolean): Record<string, SceneDocument> {
  const out: Record<string, SceneDocument> = {}
  if (typeof raw !== 'object' || raw === null) return out
  const { version, scenes } = raw as { version?: unknown; scenes?: unknown }
  if (version !== MEMORY_FORMAT_VERSION || !Array.isArray(scenes)) return out
  for (const entry of scenes) {
    try {
      const scene = parseScene(entry)
      if (exists(scene.id)) out[scene.id] = scene
    } catch {
      // A malformed entry only loses that scene's tweaks.
    }
  }
  return out
}
