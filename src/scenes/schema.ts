import { SCENE_PARAMS } from '../control/params'
import type { ProjectDocument, RecoveryDraft, SceneDocument, WorkspaceDocument } from './types'

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024

const SCENE_KEYS: Record<string, true> = {
  id: true, revision: true, name: true, tags: true, favorite: true,
  generatorVersion: true, values: true,
}
const PROJECT_KEYS: Record<string, true> = {
  format: true, schemaVersion: true, id: true, name: true, scenes: true,
  activeSceneId: true, createdAt: true, updatedAt: true,
}
const WORKSPACE_KEYS: Record<string, true> = {
  version: true, projects: true, activeProjectId: true, selectedSceneId: true, recovery: true,
}
const RECOVERY_KEYS: Record<string, true> = { projectId: true, scene: true }
const PARAM_KEYS: Record<string, true> = Object.fromEntries(SCENE_PARAMS.map((param) => [param.id, true]))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function object(value: unknown, keys: Record<string, true>, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new Error(`${label} must be a plain object`)
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !Object.hasOwn(keys, key)) {
      throw new Error(`${label} contains an unknown field: ${String(key)}`)
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      throw new Error(`${label}.${key} must be a data field`)
    }
  }
  for (const key of Object.keys(keys)) {
    if (!Object.hasOwn(value, key)) throw new Error(`${label}.${key} is required`)
  }
  return value as Record<string, unknown>
}

function array(value: unknown, min: number, max: number, label: string): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new Error(`${label} must contain ${min} to ${max} items`)
  }
  if (Reflect.ownKeys(value).length !== value.length + 1) {
    throw new Error(`${label} must be a plain array`)
  }
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index)
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      throw new Error(`${label} must contain only data items`)
    }
  }
  return value
}

function id(value: unknown, label: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error(`${label} must be a UUID`)
  return value
}

function name(value: unknown, label: string, allowBlank = false): string {
  if (typeof value !== 'string' || value.length > 120 || (!allowBlank && value.trim().length === 0)) {
    throw new Error(`${label} must contain 1 to 120 characters`)
  }
  return value
}

function date(value: unknown, label: string): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))
    || new Date(value).toISOString() !== value) {
    throw new Error(`${label} must be a valid ISO timestamp`)
  }
  return value
}

export function validateSceneValues(value: unknown): Record<string, number> {
  const input = object(value, PARAM_KEYS, 'Scene values')
  const values: Record<string, number> = {}
  for (const param of SCENE_PARAMS) {
    const candidate = input[param.id]
    if (typeof candidate !== 'number' || !Number.isFinite(candidate)
      || candidate < param.min || candidate > param.max) {
      throw new Error(`${param.label} must be a finite number between ${param.min} and ${param.max}`)
    }
    if (param.toggle && candidate !== 0 && candidate !== 1) {
      throw new Error(`${param.label} must be 0 or 1`)
    }
    if (param.step) {
      const steps = candidate / param.step
      if (Math.abs(steps - Math.round(steps)) > Number.EPSILON * Math.max(1, Math.abs(steps)) * 4) {
        throw new Error(`${param.label} must be a multiple of ${param.step}`)
      }
    }
    values[param.id] = candidate
  }
  return values
}

function scene(value: unknown, allowBlankName: boolean): SceneDocument {
  const input = object(value, SCENE_KEYS, 'Scene')
  if (input.generatorVersion !== 1) throw new Error('Unsupported scene generator version')
  if (typeof input.revision !== 'number' || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw new Error('Scene revision must be a positive safe integer')
  }
  if (typeof input.favorite !== 'boolean') throw new Error('Scene favorite must be a boolean')
  const tags = array(input.tags, 0, 32, 'Scene tags').map((tag) => {
    if (typeof tag !== 'string' || tag.length > 40) throw new Error('Scene tags must be strings of at most 40 characters')
    return tag
  })
  return {
    id: id(input.id, 'Scene ID'),
    revision: input.revision,
    name: name(input.name, 'Scene name', allowBlankName),
    tags,
    favorite: input.favorite,
    generatorVersion: 1,
    values: validateSceneValues(input.values),
  }
}

export function parseScene(value: unknown): SceneDocument {
  return scene(value, false)
}

function uniqueIds(values: readonly { id: string }[], label: string): void {
  const seen: Record<string, true> = {}
  for (const value of values) {
    if (Object.hasOwn(seen, value.id)) throw new Error(`${label} contains duplicate IDs`)
    seen[value.id] = true
  }
}

export function parseProject(value: unknown): ProjectDocument {
  const input = object(value, PROJECT_KEYS, 'Project')
  if (input.format !== 'vj-project') throw new Error('Not a VJ project')
  if (input.schemaVersion !== 1) throw new Error('Unsupported project schema version')
  const scenes = array(input.scenes, 1, 1000, 'Project scenes').map(parseScene)
  uniqueIds(scenes, 'Project scenes')
  const activeSceneId = id(input.activeSceneId, 'Active scene ID')
  if (!scenes.some((entry) => entry.id === activeSceneId)) throw new Error('Active scene does not exist in the project')
  const createdAt = date(input.createdAt, 'Project creation date')
  const updatedAt = date(input.updatedAt, 'Project update date')
  if (Date.parse(updatedAt) < Date.parse(createdAt)) throw new Error('Project update date precedes its creation')
  return {
    format: 'vj-project',
    schemaVersion: 1,
    id: id(input.id, 'Project ID'),
    name: name(input.name, 'Project name'),
    scenes,
    activeSceneId,
    createdAt,
    updatedAt,
  }
}

export function parseWorkspace(value: unknown): WorkspaceDocument {
  const input = object(value, WORKSPACE_KEYS, 'Workspace')
  if (input.version !== 1) throw new Error('Unsupported workspace version')
  const projects = array(input.projects, 1, 50, 'Workspace projects').map(parseProject)
  uniqueIds(projects, 'Workspace projects')
  const activeProjectId = id(input.activeProjectId, 'Active project ID')
  const project = projects.find((entry) => entry.id === activeProjectId)
  if (!project) throw new Error('Active project does not exist in the workspace')
  const selectedSceneId = id(input.selectedSceneId, 'Selected scene ID')
  if (!project.scenes.some((entry) => entry.id === selectedSceneId)) {
    throw new Error('Selected scene does not exist in the active project')
  }
  let recovery: RecoveryDraft | null = null
  if (input.recovery !== null) {
    const candidate = object(input.recovery, RECOVERY_KEYS, 'Recovery draft')
    const projectId = id(candidate.projectId, 'Recovery project ID')
    const recoveryProject = projects.find((entry) => entry.id === projectId)
    const recoveryScene = scene(candidate.scene, true)
    if (!recoveryProject?.scenes.some((entry) => entry.id === recoveryScene.id)) {
      throw new Error('Recovery draft does not reference an existing project scene')
    }
    recovery = { projectId, scene: recoveryScene }
  }
  return { version: 1, projects, activeProjectId, selectedSceneId, recovery }
}
