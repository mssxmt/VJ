import { SCENE_PARAMS } from '../control/params'
import { DEFAULT_PALETTE } from '../visuals/types'
import type { BackgroundConfig, LightingConfig, ProjectDocument, SceneDocument, WorkspaceDocument } from './types'

export const DEFAULT_MACRO_NAMES = ['Energy', 'Motion', 'Density', 'Color', 'Space', 'Texture', 'FX', 'Mutation'] as const

export const DEFAULT_BACKGROUND: BackgroundConfig = { colors: ['#000000', '#101418'], assetId: null }

export const DEFAULT_LIGHTING: LightingConfig = {
  keyColor: '#ffffff', keyIntensity: 3.5, fillColor: '#ffffff',
  fillIntensity: 1, ambient: 0.4, envIntensity: 0.45,
}

export function createScene(name = 'Current Machine', values?: Record<string, number>): SceneDocument {
  return {
    id: crypto.randomUUID(),
    revision: 1,
    name,
    tags: [],
    favorite: false,
    generatorVersion: 1,
    values: Object.fromEntries(SCENE_PARAMS.map((param) => [
      param.id,
      values?.[param.id] ?? param.default,
    ])),
    layers: [],
    background: { colors: [...DEFAULT_BACKGROUND.colors] as [string, string], assetId: null },
    palette: { ...DEFAULT_PALETTE },
    lighting: { ...DEFAULT_LIGHTING },
    randomization: { lockedDomains: [], intensity: 0.5 },
    macros: DEFAULT_MACRO_NAMES.map((name) => ({ name, bindings: [] })),
  }
}

export function createProject(): ProjectDocument {
  const scene = createScene()
  const now = new Date().toISOString()
  return {
    format: 'vj-project',
    schemaVersion: 1,
    id: crypto.randomUUID(),
    name: 'My Project',
    scenes: [scene],
    activeSceneId: scene.id,
    createdAt: now,
    updatedAt: now,
  }
}

export function createWorkspace(): WorkspaceDocument {
  const project = createProject()
  return {
    version: 1,
    projects: [project],
    activeProjectId: project.id,
    selectedSceneId: project.activeSceneId,
    recovery: null,
    setlist: { banks: Array.from({ length: 16 }, () => new Array<string | null>(16).fill(null)) },
  }
}
