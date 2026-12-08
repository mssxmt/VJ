import type { MaterialPreset, Palette } from '../visuals/types'
import type { SecondaryLayerKind } from '../visuals/registry'

export type { SecondaryLayerKind }

export type LockDomain = 'object' | 'motion' | 'palette' | 'background' | 'lighting' | 'fx' | 'layers'

export interface RandomizationPolicy {
  lockedDomains: LockDomain[]
  /** 0 = no change, 1 = full re-roll strength. */
  intensity: number
}
export type SceneValues = Record<string, number>

export interface SecondaryLayer {
  id: string
  enabled: boolean
  kind: SecondaryLayerKind
  seed: number
  params: Record<string, number>
  position: [number, number, number]
  /** Radians. */
  rotation: [number, number, number]
  scale: [number, number, number]
  material: MaterialPreset
}

export interface BackgroundConfig {
  /** [primary, secondary] hex colors. Kind + numeric params live in the
   *  param registry (background.*) so they stay MIDI-mappable. */
  colors: [string, string]
  /** Referenced asset for image (kind 6) / video (kind 7) backgrounds. */
  assetId: string | null
}

export interface LightingConfig {
  keyColor: string
  keyIntensity: number
  fillColor: string
  fillIntensity: number
  ambient: number
  envIntensity: number
}

/** Version 1 stores the controls the renderer can actually reproduce. Look
 *  fields (layers/palette/lighting/background) are always present after
 *  parsing — older saved scenes are default-filled on load. */
export interface SceneDocument {
  id: string
  revision: number
  name: string
  tags: string[]
  favorite: boolean
  randomization: RandomizationPolicy
  generatorVersion: 1
  values: SceneValues
  layers: SecondaryLayer[]
  background: BackgroundConfig
  palette: Palette
  lighting: LightingConfig
  /** 8 performance macros; stored per scene, driven live. */
  macros: MacroDefinition[]
}

export interface ProjectDocument {
  format: 'vj-project'
  schemaVersion: 1
  id: string
  name: string
  scenes: SceneDocument[]
  activeSceneId: string
  createdAt: string
  updatedAt: string
  /** Built-in preset project: read-only — Save redirects to Duplicate. */
  builtin?: true
}

export interface RecoveryDraft {
  projectId: string
  scene: SceneDocument
}

/** One pad assignment; slots reference scenes, never copy them. */
export type SetlistSlot = string | null

export interface Setlist {
  /** 16 banks x 16 slots of sceneIds (null = empty pad). */
  banks: SetlistSlot[][]
}

export interface MacroBinding {
  /** Registry param id (continuous, non-global). */
  paramId: string
  min: number
  max: number
  invert: boolean
}

export interface MacroDefinition {
  name: string
  bindings: MacroBinding[]
}

export interface WorkspaceDocument {
  version: 1
  projects: ProjectDocument[]
  activeProjectId: string
  selectedSceneId: string
  recovery: RecoveryDraft | null
  setlist: Setlist
}

export interface SceneRepository {
  load(): Promise<WorkspaceDocument | null>
  save(workspace: WorkspaceDocument): Promise<void>
  /** Scene memory (scenes/memory.ts), stored beside the workspace rather than
   *  in it: it changes on every take, and a workspace save in flight would
   *  otherwise race it. Optional — without it memory lasts the session. */
  loadMemory?(): Promise<unknown>
  saveMemory?(memory: unknown): Promise<void>
}
