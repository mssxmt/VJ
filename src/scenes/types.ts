export type SceneValues = Record<string, number>

/** Version 1 stores the controls the single-scene renderer can actually reproduce. */
export interface SceneDocument {
  id: string
  revision: number
  name: string
  tags: string[]
  favorite: boolean
  generatorVersion: 1
  values: SceneValues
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
}

export interface RecoveryDraft {
  projectId: string
  scene: SceneDocument
}

export interface WorkspaceDocument {
  version: 1
  projects: ProjectDocument[]
  activeProjectId: string
  selectedSceneId: string
  recovery: RecoveryDraft | null
}

export interface SceneRepository {
  load(): Promise<WorkspaceDocument | null>
  save(workspace: WorkspaceDocument): Promise<void>
}
