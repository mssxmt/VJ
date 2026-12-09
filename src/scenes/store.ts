import { create } from 'zustand'
import { getParam, normalizeParamValue } from '../control/params'
import { applySceneValues, captureSceneValues } from '../control/store'
import { applySceneLook, sameLook, useLookStore } from './look'
import { liveVariant, memoryKey, parseMemory, recallFrom, sameLiveState, serializeMemory, type SceneMemory } from './memory'
import { createScene as newScene, createWorkspace } from './defaults'
import { defaultLayerParams, normalizeLayerParams } from '../visuals/registry'
import { exportProjectArchive, importProjectArchive } from '../assets/archive'
import { isReadOnlyScene, withPresets } from '../presets'
import { AllDomainsLockedError, generateCandidates, randomizeScene, type RandomizeMode, type SceneCandidate } from './randomize'
import { MAX_IMPORT_BYTES, parseProject, parseScene, parseWorkspace } from './schema'
import { sceneRepository } from './repository'
import type { ProjectDocument, RandomizationPolicy, RecoveryDraft, SceneDocument, SceneRepository, SecondaryLayer, SecondaryLayerKind, WorkspaceDocument } from './types'
interface SceneState {
  status: 'loading' | 'ready' | 'error'
  workspace: WorkspaceDocument | null
  draft: SceneDocument | null
  dirty: boolean
  busy: boolean
  error: string | null
  controlMode: 'live' | 'draft'
  previewing: boolean
  past: SceneDocument[]
  future: SceneDocument[]
  deletedScene: SceneDocument | null
  pendingRecovery: RecoveryDraft | null
  candidates: SceneCandidate[] | null
  previewingCandidate: boolean
  /** Last on-air state of scenes that left the program with live tweaks. */
  memory: SceneMemory
  initialize: () => Promise<void>
  selectScene: (id: string, discard?: boolean) => void
  selectProject: (id: string, discard?: boolean) => void
  updateDraft: (patch: Partial<Pick<SceneDocument, 'name' | 'tags' | 'favorite'>>) => void
  setDraftLook: (patch: Partial<Pick<SceneDocument, 'palette' | 'lighting' | 'background' | 'layers'>>) => void
  addDraftLayer: (kind: SecondaryLayerKind) => void
  removeDraftLayer: (layerId: string) => void
  updateDraftLayer: (layerId: string, patch: Partial<Omit<SecondaryLayer, 'id' | 'params'>>) => void
  setDraftLayerParam: (layerId: string, paramId: string, value: number) => void
  setDraftMacros: (macros: SceneDocument['macros']) => void
  persistSetlist: (banks: (string | null)[][]) => Promise<void>
  setDraftRandomization: (patch: Partial<RandomizationPolicy>) => void
  randomizeDraft: (mode: RandomizeMode) => void
  rollVariations: (mode: RandomizeMode) => void
  clearCandidates: () => void
  tryCandidate: (index: number) => void
  keepCandidate: (index: number) => Promise<void>
  revertCandidatePreview: () => void
  setDraftParam: (id: string, value: number) => void
  beginEdit: () => void
  endEdit: () => void
  undo: () => void
  redo: () => void
  save: () => Promise<void>
  saveAs: (name?: string) => Promise<void>
  createScene: (discard?: boolean) => Promise<void>
  duplicateScene: (id: string, discard?: boolean) => Promise<void>
  deleteScene: (id: string, discard?: boolean) => Promise<void>
  restoreDeleted: () => Promise<void>
  cutScene: (id: string) => void
  previewDraft: () => void
  captureLive: () => void
  setControlMode: (mode: 'live' | 'draft') => void
  restoreRecovery: () => void
  discardRecovery: () => void
  exportProject: () => string
  exportArchive: () => Promise<{ filename: string; blob: Blob }>
  importArchive: (buffer: ArrayBuffer, discard?: boolean) => Promise<void>
  importProject: (json: string, discard?: boolean) => Promise<void>
  clearError: () => void
  flushRecovery: () => Promise<void>
  /** Put a launched scene on the program (the performance machine's commit). */
  commitProgram: (scene: SceneDocument) => void
  /** The scene as a launch should take it: the library version with its
   *  memory overlaid. Scenes outside the library (variations) pass through. */
  resolveTake: (scene: SceneDocument) => SceneDocument
  /** The scene as it is playing right now, or null when it is not on air. */
  onAirScene: (projectId: string, sceneId: string) => SceneDocument | null
  resetSceneMemory: (projectId: string, sceneId: string) => void
  flushMemory: () => Promise<void>
}

interface OnAir {
  id: string
  /** Null for scenes outside the library (auto variations): never remembered. */
  projectId: string | null
  /** The picture the scene went on air with. Only what changes on air after
   *  that is the performer's to remember. */
  baseline: SceneDocument
  /** Variation candidates are never remembered as the scene they came from. */
  transient: boolean
}

interface LiveControls {
  capture: () => Record<string, number>
  apply: (values: Record<string, number>) => void
}

const HISTORY_LIMIT = 50
const RECOVERY_DELAY = 300
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

export function currentProject(workspace: WorkspaceDocument): ProjectDocument {
  const project = workspace.projects.find((item) => item.id === workspace.activeProjectId)
  if (!project) throw new Error('Active project not found')
  return project
}

/** Resolve a scene in any project — pads keep working after a project switch.
 *  The active project wins: importing the same file twice duplicates scene
 *  IDs across projects. */
export function findScene(workspace: WorkspaceDocument, id: string): { project: ProjectDocument; scene: SceneDocument } | null {
  const active = currentProject(workspace)
  for (const project of [active, ...workspace.projects.filter((item) => item !== active)]) {
    const scene = project.scenes.find((item) => item.id === id)
    if (scene) return { project, scene }
  }
  return null
}

function sceneIn(project: ProjectDocument, id: string): SceneDocument {
  const scene = project.scenes.find((item) => item.id === id)
  if (!scene) throw new Error('Scene not found')
  return scene
}

function sameScene(a: SceneDocument, b: SceneDocument): boolean {
  return a.name === b.name && a.favorite === b.favorite
    && JSON.stringify(a.tags) === JSON.stringify(b.tags)
    && Object.keys(a.values).every((id) => a.values[id] === b.values[id])
    && sameLook(a, b)
    && JSON.stringify(a.macros) === JSON.stringify(b.macros)
}

function replaceProject(workspace: WorkspaceDocument, project: ProjectDocument): WorkspaceDocument {
  return { ...workspace, projects: workspace.projects.map((item) => item.id === project.id ? project : item) }
}

export function createSceneStore(
  repository: SceneRepository = sceneRepository,
  live: LiveControls = { capture: captureSceneValues, apply: applySceneValues },
) {
  let initialization: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let writes: Promise<void> = Promise.resolve()
  let grouping = false
  let groupRecorded = false
  let deletedIndex = 0
  /** [bank, slot] pads the deleted scene occupied, for Undo delete. */
  let deletedPads: [number, number][] = []
  let allowEditingDuringSave = false
  let onAir: OnAir | null = null
  /** The candidate tryCandidate put on air: keeping it hands the program
   *  over to the new scene. */
  let candidateOnAir: SceneCandidate | null = null
  let memoryWrites: Promise<void> = Promise.resolve()

  function queueSave(workspace: WorkspaceDocument): Promise<void> {
    const snapshot = parseWorkspace(workspace)
    const operation = writes.then(() => repository.save(snapshot))
    writes = operation.catch(() => {}) // A failed transaction must not poison later explicit retries.
    return operation
  }

  return create<SceneState>((set, get) => {
    const fail = (error: unknown) => set({ error: message(error) })
    const ready = () => {
      const state = get()
      if (state.status !== 'ready' || !state.workspace || !state.draft) throw new Error('Scene library is not ready')
      if (state.pendingRecovery) throw new Error('Restore or discard the recovered draft first')
      if (state.busy && !allowEditingDuringSave) throw new Error('A library change is still being saved')
      return { ...state, workspace: state.workspace, draft: state.draft }
    }
    const idle = () => {
      const state = ready()
      if (state.busy) throw new Error('A save is still in progress')
      return state
    }
    const allowDiscard = (discard: boolean) => {
      if (get().dirty && !discard) throw new Error('Save the draft or confirm discarding it first')
    }
    const clearGrouping = () => { grouping = false; groupRecorded = false }
    const recoverySnapshot = (): WorkspaceDocument | null => {
      const state = get()
      if (!state.workspace) return null
      const recovery = state.pendingRecovery ?? (state.dirty && state.draft
        ? { projectId: state.workspace.activeProjectId, scene: state.draft } : null)
      return { ...state.workspace, recovery }
    }
    const scheduleRecovery = () => {
      clearTimeout(timer)
      timer = setTimeout(() => { void get().flushRecovery() }, RECOVERY_DELAY)
    }
    const edit = (draft: SceneDocument) => {
      const state = ready()
      if (sameScene(draft, state.draft)) return
      const saved = sceneIn(currentProject(state.workspace), draft.id)
      const record = !grouping || !groupRecorded
      set({
        draft, dirty: !sameScene(draft, saved), future: [],
        past: record ? [...state.past, state.draft].slice(-HISTORY_LIMIT) : state.past,
      })
      if (grouping) groupRecorded = true
      scheduleRecovery()
    }
    const withErrors = (operation: () => void) => {
      try { operation() } catch (error) { fail(error) }
    }
    const persistChange = async (
      workspace: WorkspaceDocument,
      onCommit: () => void,
      options: { allowDraftEditing?: boolean } = {},
    ) => {
      clearTimeout(timer)
      allowEditingDuringSave = options.allowDraftEditing ?? false
      set({ busy: true, error: null })
      try {
        await queueSave(workspace)
        onCommit()
      } catch (error) {
        fail(error)
      } finally {
        allowEditingDuringSave = false
        set({ busy: false })
        // Edits made while the transaction was pending belong to a later recovery write.
        scheduleRecovery()
      }
    }
    const writeMemory = (memory: SceneMemory) => {
      set({ memory })
      const save = repository.saveMemory?.bind(repository)
      if (!save) return
      const snapshot = serializeMemory(memory)
      memoryWrites = memoryWrites.then(() => save(snapshot)).catch(fail)
    }
    const setMemory = (projectId: string, sceneId: string, scene: SceneDocument | null) => {
      const key = memoryKey(projectId, sceneId)
      const current = get().memory
      if (!scene && !Object.hasOwn(current, key)) return
      const next = { ...current }
      if (scene) next[key] = { projectId, scene }
      else delete next[key]
      writeMemory(next)
    }
    const savedOnAir = (current: OnAir): SceneDocument | null => {
      const project = get().workspace?.projects.find((item) => item.id === current.projectId)
      return project?.scenes.find((scene) => scene.id === current.id) ?? null
    }
    const rememberOnAir = (incoming: Pick<OnAir, 'id' | 'projectId' | 'transient'>) => {
      const outgoing = onAir
      if (!outgoing || outgoing.transient || !outgoing.projectId) return
      // Re-launching the scene on air loads it as stored. A candidate tried
      // over it is no re-launch: the scene comes back on revert.
      if (!incoming.transient && incoming.id === outgoing.id && incoming.projectId === outgoing.projectId) return
      const saved = savedOnAir(outgoing)
      if (!saved) return
      const variant = liveVariant(saved, live.capture(), useLookStore.getState())
      // Untouched on air, the library's version stands. Comparing against the
      // saved document instead would write the pre-save picture over a Save
      // made while the scene played.
      if (sameLiveState(variant, outgoing.baseline)) return
      setMemory(outgoing.projectId, outgoing.id, sameLiveState(variant, saved) ? null : variant)
    }
    /** Every switch of the live program goes through here, so the outgoing
     *  scene is remembered before its state is overwritten. */
    const putOnAir = (
      scene: SceneDocument,
      options: { projectId: string | null; baseline?: SceneDocument; transient?: boolean },
    ) => {
      const transient = options.transient ?? false
      rememberOnAir({ id: scene.id, projectId: options.projectId, transient })
      live.apply(scene.values)
      applySceneLook(scene)
      onAir = { id: scene.id, projectId: options.projectId, baseline: options.baseline ?? scene, transient }
      if (!transient) candidateOnAir = null
    }
    const recall = (projectId: string, scene: SceneDocument) => recallFrom(get().memory, projectId, scene)

    const addScene = async (scene: SceneDocument) => {
      const state = idle()
      const project = currentProject(state.workspace)
      const nextProject = parseProject({ ...project, scenes: [...project.scenes, scene], updatedAt: new Date().toISOString() })
      const next = { ...replaceProject(state.workspace, nextProject), selectedSceneId: scene.id, recovery: null }
      await persistChange(next, () => {
        clearGrouping()
        set({ workspace: next, draft: scene, dirty: false, past: [], future: [] })
      })
    }

    return {
      status: 'loading', workspace: null, draft: null, dirty: false, busy: false,
      error: null, controlMode: 'live', previewing: false, past: [], future: [],
      deletedScene: null, pendingRecovery: null,
      candidates: null, previewingCandidate: false, memory: {},

      initialize: () => {
        if (get().status === 'ready') return Promise.resolve()
        if (initialization) return initialization
        set({ status: 'loading', error: null })
        initialization = (async () => {
          try {
            // Watchdog: a tab frozen mid-load can strand the IDB request
            // forever; surface a retryable error instead of hanging.
            const stored = await Promise.race([
              repository.load(),
              new Promise<null>((_, reject) => setTimeout(() => reject(new Error('Scene storage timed out — retry')), 6000)),
            ])
            // The built-in 64-preset project rides every workspace (idempotent).
            // Re-parse after the preset refresh: it prunes pads that point at
            // presets a newer build no longer ships.
            const workspace = parseWorkspace(withPresets(stored ? parseWorkspace(stored) : createWorkspace()))
            if (!stored) await queueSave(workspace)
            // Memory is a convenience: unreadable storage only loses the tweaks.
            const rawMemory = await repository.loadMemory?.().catch(() => null)
            const known = new Set(workspace.projects.flatMap((p) => p.scenes.map((scene) => memoryKey(p.id, scene.id))))
            const memory = parseMemory(rawMemory, (projectId, sceneId) => known.has(memoryKey(projectId, sceneId)))
            const project = currentProject(workspace)
            const draft = sceneIn(project, workspace.selectedSceneId)
            set({ memory })
            onAir = null
            putOnAir(recallFrom(memory, project.id, sceneIn(project, project.activeSceneId)), { projectId: project.id })
            set({ status: 'ready', workspace, draft, pendingRecovery: workspace.recovery, dirty: false })
          } catch (error) {
            set({ status: 'error', error: message(error) })
          } finally {
            initialization = null
          }
        })()
        return initialization
      },

      selectScene: (id, discard = false) => withErrors(() => {
        const state = idle()
        if (state.workspace.selectedSceneId === id && !discard) return
        allowDiscard(discard)
        const draft = sceneIn(currentProject(state.workspace), id)
        clearGrouping()
        set({ workspace: { ...state.workspace, selectedSceneId: id, recovery: null }, draft, dirty: false, past: [], future: [], error: null })
        scheduleRecovery()
      }),
      selectProject: (id, discard = false) => withErrors(() => {
        const state = idle()
        allowDiscard(discard)
        const project = state.workspace.projects.find((item) => item.id === id)
        if (!project) throw new Error('Project not found')
        const draft = sceneIn(project, project.activeSceneId)
        putOnAir(recall(project.id, draft), { projectId: project.id })
        clearGrouping()
        set({
          workspace: { ...state.workspace, activeProjectId: id, selectedSceneId: draft.id, recovery: null },
          draft, dirty: false, past: [], future: [], deletedScene: null, previewing: false, error: null,
        })
        scheduleRecovery()
      }),
      updateDraft: (patch) => withErrors(() => {
        const state = ready()
        if (patch.name !== undefined && patch.name.length > 120) throw new Error('Scene name must be at most 120 characters')
        const tags = patch.tags?.map((tag) => tag.trim()).filter(Boolean)
        if (tags && (tags.length > 32 || tags.some((tag) => tag.length > 40))) throw new Error('Use at most 32 tags, each at most 40 characters')
        edit({ ...state.draft, ...patch, ...(tags ? { tags: [...new Set(tags)] } : {}) })
      }),
      setDraftLook: (patch) => withErrors(() => {
        const state = ready()
        const next: SceneDocument = {
          ...state.draft,
          ...(patch.palette ? { palette: { ...patch.palette } } : {}),
          ...(patch.lighting ? { lighting: { ...patch.lighting } } : {}),
          ...(patch.background ? { background: { colors: [...patch.background.colors] as [string, string], assetId: patch.background.assetId } } : {}),
          ...(patch.layers ? { layers: patch.layers.map((layer) => ({ ...layer, params: { ...layer.params } })) } : {}),
        }
        // Validate early so an invalid look never enters undo history.
        parseScene({ ...next, name: next.name.trim() || 'x' })
        edit(next)
      }),
      addDraftLayer: (kind) => withErrors(() => {
        const state = ready()
        if (state.draft.layers.length >= 2) throw new Error('A scene holds at most 2 secondary layers')
        const layer: SecondaryLayer = {
          id: crypto.randomUUID(),
          enabled: true,
          kind,
          seed: Math.floor(Math.random() * 9999),
          params: defaultLayerParams(kind),
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          material: 'chrome',
        }
        edit({ ...state.draft, layers: [...state.draft.layers, layer] })
      }),
      removeDraftLayer: (layerId) => withErrors(() => {
        const state = ready()
        edit({ ...state.draft, layers: state.draft.layers.filter((layer) => layer.id !== layerId) })
      }),
      updateDraftLayer: (layerId, patch) => withErrors(() => {
        const state = ready()
        edit({
          ...state.draft,
          layers: state.draft.layers.map((layer) => {
            if (layer.id !== layerId) return layer
            const kind = patch.kind ?? layer.kind
            const next: SecondaryLayer = {
              ...layer, ...patch, kind,
              params: patch.kind && patch.kind !== layer.kind ? defaultLayerParams(kind) : layer.params,
            }
            return next
          }),
        })
      }),
      setDraftLayerParam: (layerId, paramId, value) => withErrors(() => {
        const state = ready()
        edit({
          ...state.draft,
          layers: state.draft.layers.map((layer) => {
            if (layer.id !== layerId) return layer
            return { ...layer, params: normalizeLayerParams(layer.kind, { ...layer.params, [paramId]: value }) }
          }),
        })
      }),
      setDraftRandomization: (patch) => withErrors(() => {
        const state = ready()
        const next = { ...state.draft.randomization, ...patch }
        if (!Number.isFinite(next.intensity) || next.intensity < 0 || next.intensity > 1) {
          throw new Error('Randomization intensity must be 0..1')
        }
        edit({ ...state.draft, randomization: next })
      }),
      randomizeDraft: (mode) => withErrors(() => {
        const state = ready()
        // One edit() call = exactly one undo entry restoring the prior draft.
        const varied = randomizeScene({ scene: state.draft, mode, seed: Math.floor(Math.random() * 0xffffffff) })
        edit({ ...varied, randomization: state.draft.randomization })
      }),
      rollVariations: (mode) => withErrors(() => {
        const state = ready()
        try {
          set({ candidates: generateCandidates(state.draft, mode, Math.floor(Math.random() * 0xffffffff), 8), error: null })
        } catch (error) {
          if (error instanceof AllDomainsLockedError) throw error
          fail(error)
        }
      }),
      clearCandidates: () => set({ candidates: null }),
      tryCandidate: (index) => withErrors(() => {
        const state = idle()
        const candidate = state.candidates?.[index]
        if (!candidate) throw new Error('Candidate not found')
        // Live full-size preview on the program output; the draft stays intact.
        putOnAir(candidate.scene, { projectId: currentProject(state.workspace).id, transient: true })
        candidateOnAir = candidate
        set({ previewing: true, previewingCandidate: true })
        scheduleRecovery()
      }),
      keepCandidate: async (index) => {
        try {
          const state = idle()
          const candidate = state.candidates?.[index]
          if (!candidate) throw new Error('Candidate not found')
          const saved = parseScene({
            ...candidate.scene,
            id: crypto.randomUUID(),
            revision: 1,
            name: `${state.draft.name.slice(0, 100).trim() || 'Scene'} var ${index + 1}`,
          })
          await addScene(saved)
          const workspace = get().workspace
          const added = workspace ? findScene(workspace, saved.id) : null
          if (added && candidate === candidateOnAir && onAir?.transient) {
            onAir = { id: saved.id, projectId: added.project.id, baseline: saved, transient: false }
            candidateOnAir = null
          }
          set({ candidates: null, previewingCandidate: false })
        } catch (error) { fail(error) }
      },
      revertCandidatePreview: () => withErrors(() => {
        const state = idle()
        const project = currentProject(state.workspace)
        putOnAir(recall(project.id, sceneIn(project, project.activeSceneId)), { projectId: project.id })
        set({ previewing: false, previewingCandidate: false })
        scheduleRecovery()
      }),
      setDraftMacros: (macros) => withErrors(() => {
        const state = ready()
        // Validate through the parser so a bad binding never enters history.
        parseScene({ ...state.draft, macros, name: state.draft.name.trim() || 'x' })
        edit({ ...state.draft, macros: macros.map((m) => ({ name: m.name, bindings: m.bindings.map((b) => ({ ...b })) })) })
      }),
      persistSetlist: async (banks) => {
        try {
          const state = idle()
          if (banks.length !== 16 || banks.some((b) => b.length !== 16)) throw new Error('Setlist must be 16 banks of 16 slots')
          const next = parseWorkspace({ ...state.workspace, setlist: { banks } })
          await persistChange(next, () => set({ workspace: next }), { allowDraftEditing: true })
        } catch (error) { fail(error) }
      },
      setDraftParam: (id, value) => withErrors(() => {
        const state = ready()
        const def = getParam(id)
        if (def.scope === 'global') throw new Error('Global controls cannot be stored in a scene')
        edit({ ...state.draft, values: { ...state.draft.values, [id]: normalizeParamValue(def, value) } })
      }),
      beginEdit: () => { grouping = true; groupRecorded = false },
      endEdit: clearGrouping,
      undo: () => withErrors(() => {
        const state = ready()
        const draft = state.past.at(-1)
        if (!draft) return
        clearGrouping()
        set({ draft, dirty: !sameScene(draft, sceneIn(currentProject(state.workspace), draft.id)), past: state.past.slice(0, -1), future: [...state.future, state.draft] })
        scheduleRecovery()
      }),
      redo: () => withErrors(() => {
        const state = ready()
        const draft = state.future.at(-1)
        if (!draft) return
        clearGrouping()
        set({ draft, dirty: !sameScene(draft, sceneIn(currentProject(state.workspace), draft.id)), past: [...state.past, state.draft].slice(-HISTORY_LIMIT), future: state.future.slice(0, -1) })
        scheduleRecovery()
      }),
      save: async () => {
        try {
          const state = idle()
          const project = currentProject(state.workspace)
          if (isReadOnlyScene(project, state.draft.id)) {
            throw new Error('Presets are read-only — use "Duplicate saved" to edit your own copy')
          }
          const draftAtStart = state.draft
          const before = sceneIn(project, draftAtStart.id)
          const saved = parseScene({ ...draftAtStart, name: draftAtStart.name.trim(), revision: before.revision + 1 })
          const nextProject = { ...project, scenes: project.scenes.map((scene) => scene.id === saved.id ? saved : scene), updatedAt: new Date().toISOString() }
          const next = { ...replaceProject(state.workspace, nextProject), recovery: null }
          await persistChange(next, () => {
            const current = get().draft!
            const draft = current === draftAtStart ? saved : { ...current, revision: saved.revision }
            set({ workspace: next, draft, dirty: !sameScene(draft, saved) })
            // A saved picture supersedes the tweaks remembered against the old one.
            if (!sameLiveState(before, saved)) setMemory(project.id, saved.id, null)
          }, { allowDraftEditing: true })
        } catch (error) { fail(error) }
      },
      saveAs: async (name) => {
        try {
          const { draft } = idle()
          await addScene(parseScene({ ...draft, id: crypto.randomUUID(), revision: 1, name: (name ?? `${draft.name || 'Scene'} copy`).slice(0, 120).trim() }))
        } catch (error) { fail(error) }
      },
      createScene: async (discard = false) => {
        try {
          const state = idle()
          allowDiscard(discard)
          const name = `Scene ${currentProject(state.workspace).scenes.length + 1}`
          await addScene(newScene(name, live.capture()))
        } catch (error) { fail(error) }
      },
      duplicateScene: async (id, discard = false) => {
        try {
          const state = idle()
          allowDiscard(discard)
          const original = sceneIn(currentProject(state.workspace), id)
          await addScene(parseScene({ ...original, id: crypto.randomUUID(), revision: 1, name: `${original.name.slice(0, 115)} copy` }))
        } catch (error) { fail(error) }
      },
      deleteScene: async (id, discard = false) => {
        try {
          const state = idle()
          allowDiscard(discard)
          const project = currentProject(state.workspace)
          if (project.activeSceneId === id) throw new Error('The playing scene cannot be deleted')
          // A deleted preset would come back on the next load, but its pads would not.
          if (isReadOnlyScene(project, id)) throw new Error('Presets are read-only and cannot be deleted')
          const deleted = sceneIn(project, id)
          const index = project.scenes.indexOf(deleted)
          const nextProject = { ...project, scenes: project.scenes.filter((scene) => scene.id !== id), updatedAt: new Date().toISOString() }
          const selectedSceneId = state.workspace.selectedSceneId === id ? project.activeSceneId : state.workspace.selectedSceneId
          // Imports keep scene ids, so another project may still resolve these pads.
          const heldElsewhere = state.workspace.projects.some((p) => p.id !== project.id && p.scenes.some((scene) => scene.id === id))
          const pads: [number, number][] = []
          const banks = state.workspace.setlist.banks.map((bank, b) => bank.map((slot, s) => {
            if (slot !== id || heldElsewhere) return slot
            pads.push([b, s])
            return null
          }))
          const next = { ...replaceProject(state.workspace, nextProject), selectedSceneId, recovery: null, setlist: { banks } }
          await persistChange(next, () => {
            deletedIndex = index
            deletedPads = pads
            clearGrouping()
            set({ workspace: next, draft: sceneIn(nextProject, selectedSceneId), dirty: false, past: [], future: [], deletedScene: deleted })
          })
        } catch (error) { fail(error) }
      },
      restoreDeleted: async () => {
        try {
          const state = idle()
          const deleted = state.deletedScene
          if (!deleted) return
          const project = currentProject(state.workspace)
          const scenes = [...project.scenes]
          scenes.splice(deletedIndex, 0, deleted)
          // Pads reassigned while the scene was gone keep their new scene.
          const banks = state.workspace.setlist.banks.map((bank) => [...bank])
          for (const [b, s] of deletedPads) if (banks[b][s] === null) banks[b][s] = deleted.id
          const next = {
            ...replaceProject(state.workspace, { ...project, scenes, updatedAt: new Date().toISOString() }),
            setlist: { banks },
          }
          await persistChange({ ...next, recovery: recoverySnapshot()?.recovery ?? null }, () => set({ workspace: next, deletedScene: null }))
        } catch (error) { fail(error) }
      },
      cutScene: (id) => withErrors(() => {
        // Marks the library's playing scene. The program switch itself is
        // driven by the caller through the performance machine (dispatch
        // scene.launch), which commits back here when the take lands.
        const state = idle()
        const project = currentProject(state.workspace)
        sceneIn(project, id)
        set({ workspace: replaceProject(state.workspace, { ...project, activeSceneId: id }), previewing: false, previewingCandidate: false })
        scheduleRecovery()
      }),
      previewDraft: () => withErrors(() => {
        const state = idle()
        const project = currentProject(state.workspace)
        // On air as an edit of the scene: what the draft adds over the version
        // a launch would play is remembered when it leaves (Save stores it).
        putOnAir(state.draft, { projectId: project.id, baseline: recall(project.id, sceneIn(project, state.draft.id)) })
        set({ workspace: replaceProject(state.workspace, { ...project, activeSceneId: state.draft.id }), previewing: true })
        scheduleRecovery()
      }),
      captureLive: () => withErrors(() => {
        const state = ready()
        clearGrouping()
        edit({ ...state.draft, values: live.capture() })
        set({ controlMode: 'draft' })
      }),
      setControlMode: (controlMode) => set({ controlMode }),
      restoreRecovery: () => withErrors(() => {
        const state = get()
        if (!state.workspace || !state.pendingRecovery) return
        const recovery = state.pendingRecovery
        const project = state.workspace.projects.find((item) => item.id === recovery.projectId)
        if (!project) throw new Error('Recovery project not found')
        const saved = sceneIn(project, recovery.scene.id)
        if (state.workspace.activeProjectId !== project.id) putOnAir(recall(project.id, sceneIn(project, project.activeSceneId)), { projectId: project.id })
        set({
          workspace: { ...state.workspace, activeProjectId: project.id, selectedSceneId: recovery.scene.id },
          draft: recovery.scene, dirty: !sameScene(recovery.scene, saved), pendingRecovery: null,
          past: [saved], future: [], controlMode: 'draft',
        })
        scheduleRecovery()
      }),
      discardRecovery: () => {
        const state = get()
        if (!state.workspace) return
        set({ pendingRecovery: null, workspace: { ...state.workspace, recovery: null } })
        scheduleRecovery()
      },
      exportProject: () => {
        const state = ready()
        return JSON.stringify(parseProject(currentProject(state.workspace)), null, 2)
      },

      exportArchive: async () => {
        const state = ready()
        return exportProjectArchive(parseProject(currentProject(state.workspace)))
      },

      importArchive: async (buffer, discard = false) => {
        try {
          const state = idle()
          allowDiscard(discard)
          const { project } = await importProjectArchive(buffer)
          const withNewId = { ...project, id: crypto.randomUUID() }
          const next = parseWorkspace(withPresets({
            ...state.workspace,
            projects: [...state.workspace.projects, withNewId],
            activeProjectId: withNewId.id,
            selectedSceneId: withNewId.activeSceneId,
            recovery: null,
          }))
          await persistChange(next, () => {
            const draft = sceneIn(withNewId, withNewId.activeSceneId)
            putOnAir(draft, { projectId: withNewId.id })
            clearGrouping()
            set({ workspace: next, draft, dirty: false, past: [], future: [], deletedScene: null, previewing: false })
          })
        } catch (error) { fail(error) }
      },
      importProject: async (json, discard = false) => {
        try {
          const state = idle()
          allowDiscard(discard)
          if (new TextEncoder().encode(json).byteLength > MAX_IMPORT_BYTES) throw new Error('Project file is too large')
          const imported = parseProject(JSON.parse(json))
          const project = { ...imported, id: crypto.randomUUID() }
          const next = parseWorkspace({ ...state.workspace, projects: [...state.workspace.projects, project], activeProjectId: project.id, selectedSceneId: project.activeSceneId, recovery: null })
          await persistChange(next, () => {
            const draft = sceneIn(project, project.activeSceneId)
            putOnAir(draft, { projectId: project.id })
            clearGrouping()
            set({ workspace: next, draft, dirty: false, past: [], future: [], deletedScene: null, previewing: false })
          })
        } catch (error) { fail(error) }
      },
      clearError: () => set({ error: null }),
      flushRecovery: async () => {
        clearTimeout(timer)
        if (get().busy || get().status !== 'ready') return
        const snapshot = recoverySnapshot()
        if (!snapshot) return
        try { await queueSave(snapshot) } catch (error) { fail(error) }
      },
      commitProgram: (scene) => {
        const workspace = get().workspace
        const found = workspace ? findScene(workspace, scene.id) : null
        putOnAir(scene, { projectId: found?.project.id ?? null })
      },
      resolveTake: (scene) => {
        const workspace = get().workspace
        const found = workspace ? findScene(workspace, scene.id) : null
        return found ? recall(found.project.id, found.scene) : scene
      },
      onAirScene: (projectId, sceneId) => {
        const current = onAir
        if (!current || current.transient || current.id !== sceneId || current.projectId !== projectId) return null
        const saved = savedOnAir(current)
        return saved ? liveVariant(saved, live.capture(), useLookStore.getState()) : null
      },
      resetSceneMemory: (projectId, sceneId) => withErrors(() => {
        setMemory(projectId, sceneId, null)
        const current = onAir
        if (!current || current.transient || current.id !== sceneId || current.projectId !== projectId) return
        const saved = savedOnAir(current)
        if (!saved) return
        putOnAir(saved, { projectId })
        // The saved version is what plays now, not the previewed draft.
        set({ previewing: false, previewingCandidate: false })
      }),
      flushMemory: () => memoryWrites,
    }
  })
}

export const useSceneStore = createSceneStore()
