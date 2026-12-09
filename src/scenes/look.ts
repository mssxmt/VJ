// Live look state: the scene-document fields that drive rendering but are not
// numeric params (palette, lighting, background colors, secondary layers).
// Cut/Preview/initialize publish a scene's look here; the WorldEditor edits
// the DRAFT document (same discipline as scene values — save writes Draft,
// never Live) and Preview applies it.
import { create } from 'zustand'
import { DEFAULT_BACKGROUND, DEFAULT_LIGHTING } from './defaults'
import { DEFAULT_PALETTE } from '../visuals/types'
import type { LightingConfig, SceneDocument, SecondaryLayer } from './types'
import { activateMacros } from '../control/macros'
import type { Palette } from '../visuals/types'

interface LookState {
  palette: Palette
  lighting: LightingConfig
  bgColors: [string, string]
  bgAssetId: string | null
  layers: SecondaryLayer[]
}

export const useLookStore = create<LookState>(() => ({
  palette: { ...DEFAULT_PALETTE },
  lighting: { ...DEFAULT_LIGHTING },
  bgColors: [...DEFAULT_BACKGROUND.colors] as [string, string],
  bgAssetId: null,
  layers: [],
}))

/** Publish one scene's look to the live renderer (Cut / Preview / boot). */
export function applySceneLook(scene: SceneDocument): void {
  activateMacros(scene.macros)
  useLookStore.setState({
    palette: { ...scene.palette },
    lighting: { ...scene.lighting },
    bgColors: [...scene.background.colors] as [string, string],
    bgAssetId: scene.background.assetId,
    layers: scene.layers.map((layer) => ({ ...layer, params: { ...layer.params } })),
  })
}

/** The look a scene WOULD produce — used by dirty comparison. */
export function lookOf(scene: SceneDocument): Pick<LookState, 'palette' | 'lighting' | 'bgColors' | 'bgAssetId'> & { layers: SecondaryLayer[] } {
  return {
    palette: scene.palette,
    lighting: scene.lighting,
    bgColors: scene.background.colors,
    bgAssetId: scene.background.assetId,
    layers: scene.layers,
  }
}

export function sameLook(a: SceneDocument, b: SceneDocument): boolean {
  return JSON.stringify(lookOf(a)) === JSON.stringify(lookOf(b))
    && JSON.stringify(a.randomization) === JSON.stringify(b.randomization)
}
