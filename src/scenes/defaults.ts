import { SCENE_PARAMS } from '../control/params'
import type { ProjectDocument, SceneDocument, WorkspaceDocument } from './types'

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
  }
}
