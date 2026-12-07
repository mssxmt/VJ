// Preset project integration: every workspace carries the built-in project.
// The fixed project id makes seeding idempotent, and every load REFRESHES the
// shipped scenes from code — a stored copy would otherwise freeze the presets
// at whatever version first ran. Scene ids are deterministic per (world,
// role), so pads and selections that point at presets survive. Scenes the
// user adds there (Duplicate saved / Save as) are theirs and are kept.
import type { ProjectDocument, WorkspaceDocument } from '../scenes/types'
import { buildAllPresets, isPresetSceneId } from './scenes'

export const PRESET_PROJECT_ID = '00000000-0abc-40c0-8000-00000000abcd'

export function buildPresetProject(): ProjectDocument {
  const now = new Date(0).toISOString() // stable: presets never "update"
  const scenes = buildAllPresets()
  return {
    format: 'vj-project',
    schemaVersion: 1,
    id: PRESET_PROJECT_ID,
    name: `Presets (${scenes.length})`,
    scenes,
    activeSceneId: scenes[0]!.id,
    createdAt: now,
    updatedAt: now,
    builtin: true,
  }
}

/** Shipped presets are read-only; user scenes in the presets project are not. */
export function isReadOnlyScene(project: ProjectDocument, sceneId: string): boolean {
  return project.builtin === true && isPresetSceneId(sceneId)
}

/** Ensure the workspace carries the current preset project (parsed, not yet
 *  saved). The playing/selected scene is kept when it still exists. */
export function withPresets(workspace: WorkspaceDocument): WorkspaceDocument {
  const fresh = buildPresetProject()
  const index = workspace.projects.findIndex((p) => p.id === PRESET_PROJECT_ID)
  if (index < 0) return { ...workspace, projects: [...workspace.projects, fresh] }

  const stored = workspace.projects[index]!
  const own = stored.scenes.filter((scene) => !isPresetSceneId(scene.id))
  const scenes = [...fresh.scenes, ...own]
  const has = (id: string) => scenes.some((scene) => scene.id === id)
  const project = { ...fresh, scenes, activeSceneId: has(stored.activeSceneId) ? stored.activeSceneId : fresh.activeSceneId }
  const projects = workspace.projects.map((p, i) => (i === index ? project : p))
  const onPresets = workspace.activeProjectId === PRESET_PROJECT_ID
  const recoveryLost = workspace.recovery?.projectId === PRESET_PROJECT_ID && !has(workspace.recovery.scene.id)
  return {
    ...workspace,
    projects,
    selectedSceneId: onPresets && !has(workspace.selectedSceneId) ? project.activeSceneId : workspace.selectedSceneId,
    recovery: recoveryLost ? null : workspace.recovery,
  }
}
