// Deck parameter/look source: the deck-runtime seam from P03, completed so a
// deck owns not just mutable render state but its own parameter base and look
// snapshot. Deck A mirrors the live stores; deck B carries the scene snapshot
// loaded onto it. Components subscribe instead of touching global stores —
// mounting two decks then cannot cross-talk structurally either.
import { createContext, useContext } from 'react'
import * as THREE from 'three'
import { PARAMS, SCENE_PARAMS, getParam } from '../control/params'
import { effectiveValue, useParamStore } from '../control/store'
import { useLookStore } from '../scenes/look'
import type { SceneDocument } from '../scenes/types'
import type { Palette } from '../visuals/types'
import type { LightingConfig } from '../scenes/types'
import { createHudTracking, type HudTracking } from '../hud/tracking'
import { createHudSurface, type HudSurface } from '../hud/hudCanvas'
import { createOrientation, type MachineOrientation } from '../machine/orientation'

export interface LookSnapshot {
  palette: Palette
  lighting: LightingConfig
  bgColors: [string, string]
  bgAssetId: string | null
  layers: SceneDocument['layers']
}

export type ValuesSnapshot = Record<string, number>

export interface DeckRuntime {
  /** Effective per-frame value (base + modulation, clamped to range). */
  read(id: string): number
  /** Base+modulation snapshot for structural (regenerating) reads. */
  values(): ValuesSnapshot
  /** Monotonic version; bumps when `values()` output changes structurally. */
  valuesVersion(): number
  onValuesChange(cb: () => void): () => void
  /** Bumps when a scene is (re)loaded onto this deck — runtime re-anchors. */
  sceneEpoch(): number
  onSceneEpoch(cb: () => void): () => void
  /** The same object until the look changes, so it is a valid
   *  useSyncExternalStore snapshot as-is. */
  look(): LookSnapshot
  onLookChange(cb: () => void): () => void
  orientation: MachineOrientation
  tracking: HudTracking
  hudSurface(): HudSurface
  /** Punch-in envelope (0-1) advanced by this deck's <Punch> component. */
  punch: { value: number }
  /** Set by the compositor at frame start: false while this deck is not
   *  part of the program mix, so its per-frame work (HUD paint, particle
   *  integration, part animation) is skipped instead of burning CPU for an
   *  invisible picture. */
  active: { value: boolean }
}

/** 1x1 transparent placeholder so the overlay shader binds a valid sampler
 *  before the deck's HUD paints its first frame. Immutable and shared. */
export const EMPTY_HUD_TEXTURE = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)

function clampToRange(id: string, value: number): number {
  const p = getParam(id)
  return Math.min(p.max, Math.max(p.min, value))
}

/** Live-source deck (deck A / the "Live" surface): mirrors the global param
 *  store + AUTO modulation map + look store. */
export function createLiveDeckRuntime(): DeckRuntime {
  let lookSource: ReturnType<typeof useLookStore.getState> | null = null
  let lookSnapshot: LookSnapshot | null = null
  return {
    // The FULL evaluation chain — scene base + macro offsets + AUTO
    // modulation + manual holds — drives the actual render. A plain
    // base+modulation read here silently ignored holds and macros, so
    // scene switches reset the picture no matter what the hold ledger said.
    read: (id) => effectiveValue(id),
    values() {
      const out: ValuesSnapshot = {}
      for (const p of PARAMS) out[p.id] = effectiveValue(p.id)
      return out
    },
    // The live deck re-anchors on the param store's own scene epoch (bumped
    // by applySceneValues); there is no separate load lifecycle.
    sceneEpoch: () => useParamStore.getState().sceneEpoch,
    onValuesChange(cb) {
      return useParamStore.subscribe(cb)
    },
    valuesVersion() {
      const v = useParamStore.getState().values
      // Structural machine params only — AUTO's continuous modulation must
      // never trigger a regeneration.
      return useParamStore.getState().sceneEpoch * 1e6
        + v['machine.pattern'] * 104729
        + v['machine.seed'] * 7919
        + v['machine.partCount'] * 31
        + v['machine.symmetry'] * 17
        + Math.round(v['machine.complexity'] * 1000)
        + Math.round(v['machine.scaleSpread'] * 1000) * 13
    },
    onSceneEpoch(cb) {
      return useParamStore.subscribe(cb)
    },
    look() {
      const look = useLookStore.getState()
      if (look !== lookSource || !lookSnapshot) {
        lookSource = look
        lookSnapshot = { palette: look.palette, lighting: look.lighting, bgColors: look.bgColors, bgAssetId: look.bgAssetId, layers: look.layers }
      }
      return lookSnapshot
    },
    onLookChange(cb) {
      return useLookStore.subscribe(cb)
    },
    orientation: createOrientation(),
    tracking: createHudTracking(),
    hudSurface() {
      return liveSurface()
    },
    punch: { value: 0 },
    active: { value: true },
  }
}

// The live deck's HUD surface is still lazy (created at first paint).
let liveHudSurface: HudSurface | null = null
function liveSurface(): HudSurface {
  if (!liveHudSurface) liveHudSurface = createHudSurface()
  return liveHudSurface
}

/** Snapshot-source deck (deck B): holds the scene document loaded onto it. */
export function createSnapshotDeckRuntime(): DeckRuntime {
  let base: ValuesSnapshot = Object.fromEntries(SCENE_PARAMS.map((p) => [p.id, p.default]))
  let look: LookSnapshot = {
    palette: { main: '#464b52', accent: '#33373d', emission: '#cfe8ff' },
    lighting: { keyColor: '#ffffff', keyIntensity: 3.5, fillColor: '#ffffff', fillIntensity: 1, ambient: 0.4, envIntensity: 0.45 },
    bgColors: ['#000000', '#101418'],
    bgAssetId: null,
    layers: [],
  }
  let version = 0
  let epoch = 0
  const valueListeners = new Set<() => void>()
  const epochListeners = new Set<() => void>()
  const lookListeners = new Set<() => void>()
  let surface: HudSurface | null = null
  return {
    read(id) {
      return clampToRange(id, base[id] ?? getParam(id).default)
    },
    values: () => base,
    valuesVersion: () => version,
    onValuesChange(cb) {
      valueListeners.add(cb)
      return () => valueListeners.delete(cb)
    },
    sceneEpoch: () => epoch,
    onSceneEpoch(cb) {
      epochListeners.add(cb)
      return () => epochListeners.delete(cb)
    },
    look: () => look,
    onLookChange(cb) {
      lookListeners.add(cb)
      return () => lookListeners.delete(cb)
    },
    orientation: createOrientation(),
    tracking: createHudTracking(),
    hudSurface() {
      if (!surface) surface = createHudSurface()
      return surface
    },
    punch: { value: 0 },
    active: { value: false },
    /** Load a scene onto this deck (performance store only). */
    __load(scene: SceneDocument) {
      base = { ...scene.values }
      look = { palette: { ...scene.palette }, lighting: { ...scene.lighting }, bgColors: [...scene.background.colors] as [string, string], bgAssetId: scene.background.assetId, layers: scene.layers.map((l) => ({ ...l, params: { ...l.params } })) }
      version++
      epoch++
      for (const cb of valueListeners) cb()
      for (const cb of epochListeners) cb()
      for (const cb of lookListeners) cb()
    },
  } as DeckRuntime & { __load(scene: SceneDocument): void }
}

export const DeckContext = createContext<DeckRuntime | null>(null)

export function useDeck(): DeckRuntime {
  const deck = useContext(DeckContext)
  if (!deck) throw new Error('useDeck requires a DeckContext provider')
  return deck
}
