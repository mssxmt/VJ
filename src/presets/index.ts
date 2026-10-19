// Preset project integration: every workspace carries the read-only built-in
// project (64 scenes). Seeding is idempotent — the fixed project id means a
// re-seed detects the existing project and keeps user renames/selections.
import type { ProjectDocument, WorkspaceDocument } from '../scenes/types'
import { buildAllPresets } from './scenes'

export const PRESET_PROJECT_ID = '00000000-0abc-40c0-8000-00000000abcd'

export function buildPresetProject(): ProjectDocument {
  const now = new Date(0).toISOString() // stable: presets never "update"
  return {
    format: 'vj-project',
    schemaVersion: 1,
    id: PRESET_PROJECT_ID,
    name: 'Presets (64)',
    scenes: buildAllPresets(),
    activeSceneId: '',
    createdAt: now,
    updatedAt: now,
    builtin: true,
  }
}

/** Ensure the preset project exists in a workspace (parsed, not yet saved). */
export function withPresets(workspace: WorkspaceDocument): WorkspaceDocument {
  if (workspace.projects.some((p) => p.id === PRESET_PROJECT_ID)) return workspace
  const preset = buildPresetProject()
  preset.activeSceneId = preset.scenes[0]!.id
  return { ...workspace, projects: [...workspace.projects, preset] }
}
