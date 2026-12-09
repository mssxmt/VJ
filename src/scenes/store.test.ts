import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applySceneValues, captureSceneValues, resetParams, useParamStore } from '../control/store'
import { useHoldStore } from '../control/holds'
import { useLookStore } from './look'
import { memoryKey, memoryUsesAsset } from './memory'
import { usePerformanceStore } from '../performance/store'
import { dispatch } from '../control/commands'
import { createSceneStore, currentProject, useSceneStore } from './store'
import type { SceneRepository, WorkspaceDocument } from './types'
import { PRESET_PROJECT_ID, buildPresetProject } from '../presets'

class MemoryRepository implements SceneRepository {
  saved: WorkspaceDocument | null = null
  memory: unknown = null
  failure: Error | null = null
  barrier: Promise<void> | null = null

  async load() {
    return structuredClone(this.saved)
  }

  async loadMemory() {
    return structuredClone(this.memory)
  }

  async saveMemory(memory: unknown) {
    this.memory = structuredClone(memory)
  }

  async save(workspace: WorkspaceDocument) {
    if (this.barrier) await this.barrier
    if (this.failure) throw this.failure
    this.saved = structuredClone(workspace)
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  resetParams()
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})

/** dispatch() talks to the singleton stores; mirror the isolated store in. */
function mirrorToSingleton(store: ReturnType<typeof createSceneStore>): void {
  const s = store.getState()
  useSceneStore.setState({
    status: s.status, workspace: s.workspace, draft: s.draft, dirty: s.dirty,
    busy: s.busy, error: s.error, controlMode: s.controlMode, previewing: s.previewing,
    past: s.past, future: s.future, deletedScene: s.deletedScene, pendingRecovery: s.pendingRecovery,
    candidates: s.candidates, previewingCandidate: s.previewingCandidate, memory: s.memory,
  })
}

/** Flush a pending performance take like the renderer would: warm deck B
 *  (markReady) then pump the transition loop until it commits. */
async function flushTake(): Promise<void> {
  const perf = usePerformanceStore.getState()
  perf.markReady()
  for (let i = 0; i < 5 && (usePerformanceStore.getState().pending || usePerformanceStore.getState().transition); i++) {
    usePerformanceStore.getState().pump(performance.now() / 1000 + i * 5)
    await Promise.resolve()
  }
}

async function setup() {
  const repository = new MemoryRepository()
  const store = createSceneStore(repository)
  await store.getState().initialize()
  return { repository, store }
}

describe('scene editing and persistence', () => {
  it('edits look fields on the Draft only and applies them on Preview/Cut', async () => {
    const { store } = await setup()
    const originalLook = { ...useLookStore.getState() }
    store.getState().setDraftLook({ palette: { main: '#ff8800', accent: '#221100', emission: '#ffd0a0' } })
    store.getState().addDraftLayer('swarm')
    store.getState().setDraftLayerParam(store.getState().draft!.layers[0].id, 'count', 900)
    // Draft edits never reach the live renderer.
    expect(useLookStore.getState().palette.main).toBe(originalLook.palette.main)
    expect(useLookStore.getState().layers).toHaveLength(0)

    store.getState().previewDraft()
    expect(useLookStore.getState().palette.main).toBe('#ff8800')
    expect(useLookStore.getState().layers[0].params.count).toBe(900)

    await store.getState().save()
    store.getState().setDraftLook({ palette: { main: '#0088ff', accent: '#001122', emission: '#a0d0ff' } })
    store.getState().removeDraftLayer(store.getState().draft!.layers[0].id)
    await store.getState().save()
    // Cut applies the saved revision, not the newest draft.
    const savedId = currentProject(store.getState().workspace!).scenes[0].id
    mirrorToSingleton(store)
    dispatch({ type: 'scene.launch', sceneId: savedId }, 'ui')
    await flushTake()
    expect(useLookStore.getState().palette.main).toBe('#0088ff')
    expect(useLookStore.getState().layers).toHaveLength(0)

    // Kind switches reset params to the new kind's defaults.
    store.getState().addDraftLayer('primitives')
    const layerId = store.getState().draft!.layers[0].id
    store.getState().updateDraftLayer(layerId, { kind: 'ribbons' })
    expect(store.getState().draft!.layers[0].kind).toBe('ribbons')
    expect(store.getState().draft!.layers[0].params).hasOwnProperty('strands')
  })
  it('keeps draft, saved scene and live output separate until explicit Save and Cut', async () => {
    const { store } = await setup()
    const original = captureSceneValues()
    const id = store.getState().draft!.id
    store.getState().setDraftParam('machine.seed', 818)
    store.getState().updateDraft({ name: 'Relic' })
    expect(captureSceneValues()).toEqual(original)
    expect(currentProject(store.getState().workspace!).scenes[0].values).toEqual(original)

    await store.getState().save()
    expect(captureSceneValues()).toEqual(original)
    mirrorToSingleton(store)
    dispatch({ type: 'scene.launch', sceneId: id }, 'ui')
    await flushTake()
    expect(captureSceneValues()['machine.seed']).toBe(818)
    expect(store.getState().dirty).toBe(false)

    store.getState().setDraftParam('machine.seed', 919)
    store.getState().previewDraft()
    expect(captureSceneValues()['machine.seed']).toBe(919)
    expect(currentProject(store.getState().workspace!).scenes[0].values['machine.seed']).toBe(818)
  })

  it('persists ten distinct scenes and restores the selected saved output after restart', async () => {
    const { repository, store } = await setup()
    for (let index = 1; index <= 10; index++) {
      store.getState().setDraftParam('machine.seed', index * 53)
      store.getState().updateDraft({ name: `Scene ${index}` })
      await store.getState().save()
      if (index < 10) await store.getState().duplicateScene(store.getState().draft!.id)
    }
    const project = currentProject(store.getState().workspace!)
    const recalled = project.scenes[4]
    store.getState().cutScene(recalled.id)
    await store.getState().flushRecovery()
    const restarted = createSceneStore(repository)
    await restarted.getState().initialize()

    expect(currentProject(restarted.getState().workspace!).scenes.map((scene) => scene.values['machine.seed']))
      .toEqual(Array.from({ length: 10 }, (_, index) => (index + 1) * 53))
    expect(captureSceneValues()['machine.seed']).toBe(recalled.values['machine.seed'])
    expect(restarted.getState().draft!.name).toBe('Scene 10')
  })

  it('leaves the saved document unchanged and draft dirty after a failed save, then permits retry', async () => {
    const { repository, store } = await setup()
    const previous = structuredClone(repository.saved)
    store.getState().setDraftParam('effects.bloom', 2.4)
    repository.failure = new Error('Quota exceeded')
    await store.getState().save()
    expect(repository.saved).toEqual(previous)
    expect(store.getState().dirty).toBe(true)
    expect(store.getState().error).toContain('Quota exceeded')
    repository.failure = null
    await store.getState().save()
    expect(store.getState().dirty).toBe(false)
    expect(currentProject(repository.saved!).scenes[0].values['effects.bloom']).toBe(2.4)
  })

  it('does not overwrite newer draft edits when an earlier Save finishes', async () => {
    const { repository, store } = await setup()
    let release!: () => void
    repository.barrier = new Promise<void>((resolve) => { release = resolve })
    store.getState().setDraftParam('machine.seed', 123)
    const saving = store.getState().save()
    store.getState().setDraftParam('machine.seed', 456)
    release()
    await saving
    expect(currentProject(store.getState().workspace!).scenes[0].values['machine.seed']).toBe(123)
    expect(store.getState().draft!.values['machine.seed']).toBe(456)
    expect(store.getState().dirty).toBe(true)
    await store.getState().flushRecovery()
    expect(repository.saved!.recovery!.scene.values['machine.seed']).toBe(456)
  })

  it('groups a slider gesture into one undo and preserves dirty edits when selection is refused', async () => {
    const { store } = await setup()
    const first = store.getState().draft!.id
    await store.getState().duplicateScene(first)
    const before = store.getState().draft!
    store.getState().beginEdit()
    store.getState().setDraftParam('machine.seed', 25)
    store.getState().setDraftParam('machine.seed', 50)
    store.getState().endEdit()
    store.getState().selectScene(first)
    expect(store.getState().draft!.values['machine.seed']).toBe(50)
    expect(store.getState().workspace!.selectedSceneId).toBe(before.id)
    store.getState().undo()
    expect(store.getState().draft!.values).toEqual(before.values)
    expect(store.getState().dirty).toBe(false)
    store.getState().redo()
    expect(store.getState().draft!.values['machine.seed']).toBe(50)
  })

  it('recovers an unfinished name and values without automatically sending the draft to output', async () => {
    const { repository, store } = await setup()
    const liveBefore = captureSceneValues()
    store.getState().updateDraft({ name: ' ' })
    store.getState().setDraftParam('machine.seed', 701)
    await store.getState().flushRecovery()
    const restarted = createSceneStore(repository)
    await restarted.getState().initialize()
    expect(restarted.getState().pendingRecovery!.scene.name).toBe(' ')
    expect(captureSceneValues()).toEqual(liveBefore)
    restarted.getState().restoreRecovery()
    expect(restarted.getState().draft!.values['machine.seed']).toBe(701)
    expect(restarted.getState().dirty).toBe(true)
    expect(captureSceneValues()).toEqual(liveBefore)
  })

  it('rejects an invalid import without losing even a confirmed-discard draft, and imports valid projects separately', async () => {
    const { repository, store } = await setup()
    const original = structuredClone(repository.saved)
    const json = store.getState().exportProject()
    store.getState().setDraftParam('machine.seed', 601)
    await store.getState().importProject('{"schemaVersion":999}', true)
    expect(store.getState().dirty).toBe(true)
    expect(store.getState().draft!.values['machine.seed']).toBe(601)
    expect(repository.saved).toEqual(original)

    await store.getState().importProject(json, true)
    // The imported project lands after the built-in presets project.
    const projects = store.getState().workspace!.projects
    expect(projects).toHaveLength(3) // user + presets + imported
    expect(projects.find((p) => p.id === original!.projects[0].id)).toEqual(original!.projects[0])
    expect(store.getState().workspace!.activeProjectId).not.toBe(original!.activeProjectId)
  })

  it('protects the playing scene from deletion and can restore a deleted idle scene', async () => {
    const { store } = await setup()
    const playing = store.getState().draft!
    await store.getState().deleteScene(playing.id)
    expect(store.getState().error).toContain('playing')
    await store.getState().duplicateScene(playing.id)
    const duplicate = store.getState().draft!
    await store.getState().deleteScene(duplicate.id)
    expect(currentProject(store.getState().workspace!).scenes).toEqual([playing])
    await store.getState().restoreDeleted()
    expect(currentProject(store.getState().workspace!).scenes[1]).toEqual(duplicate)
  })

  it('deleting a scene empties its pads; undo delete puts it back on pads still empty', async () => {
    const { repository, store } = await setup()
    const playing = store.getState().draft!
    await store.getState().duplicateScene(playing.id)
    const doomed = store.getState().draft!
    const banks = Array.from({ length: 16 }, () => new Array<string | null>(16).fill(null))
    banks[0][0] = doomed.id
    banks[0][1] = playing.id
    banks[5][9] = doomed.id
    await store.getState().persistSetlist(banks)
    expect(store.getState().error).toBeNull()

    await store.getState().deleteScene(doomed.id)
    expect(store.getState().error).toBeNull()
    const after = store.getState().workspace!.setlist.banks
    expect(after[0][0]).toBeNull()
    expect(after[5][9]).toBeNull()
    expect(after[0][1]).toBe(playing.id)
    expect(repository.saved!.setlist.banks[0][0]).toBeNull()

    // Pad 5/9 was reused while the scene was gone: the restore leaves it alone.
    const reused = after.map((bank) => [...bank])
    reused[5][9] = playing.id
    await store.getState().persistSetlist(reused)
    await store.getState().restoreDeleted()
    const restored = store.getState().workspace!.setlist.banks
    expect(restored[0][0]).toBe(doomed.id)
    expect(restored[5][9]).toBe(playing.id)
    expect(repository.saved!.setlist.banks[0][0]).toBe(doomed.id)
  })

  it('deleting a scene keeps the pads when another project still holds the same scene id', async () => {
    const { store } = await setup()
    const playing = store.getState().draft!
    await store.getState().duplicateScene(playing.id)
    const shared = store.getState().draft!
    // A re-imported project keeps its scene ids, so both projects hold `shared`.
    await store.getState().importProject(store.getState().exportProject(), true)
    const banks = Array.from({ length: 16 }, () => new Array<string | null>(16).fill(null))
    banks[0][0] = shared.id
    await store.getState().persistSetlist(banks)

    await store.getState().deleteScene(shared.id)
    expect(store.getState().error).toBeNull()
    expect(currentProject(store.getState().workspace!).scenes.some((s) => s.id === shared.id)).toBe(false)
    expect(store.getState().workspace!.setlist.banks[0][0]).toBe(shared.id)
  })

  it('a copy made while browsing the presets can be saved and survives a reload; shipped presets stay read-only', async () => {
    const { repository, store } = await setup()
    store.getState().selectProject(PRESET_PROJECT_ID, true)
    const presets = currentProject(store.getState().workspace!)
    const shipped = presets.scenes[1]!
    await store.getState().duplicateScene(shipped.id)
    const copy = store.getState().draft!
    store.getState().setDraftParam('machine.seed', 701)
    await store.getState().save()
    expect(store.getState().error).toBeNull()

    const restarted = createSceneStore(repository)
    await restarted.getState().initialize()
    const reloaded = restarted.getState().workspace!.projects.find((p) => p.id === PRESET_PROJECT_ID)!
    expect(reloaded.scenes.find((s) => s.id === copy.id)?.values['machine.seed']).toBe(701)
    expect(reloaded.scenes.filter((s) => s.id !== copy.id)).toEqual(buildPresetProject().scenes)

    const banks = Array.from({ length: 16 }, () => new Array<string | null>(16).fill(null))
    banks[0][0] = shipped.id
    await restarted.getState().persistSetlist(banks)
    await restarted.getState().deleteScene(shipped.id)
    expect(restarted.getState().error).toMatch(/read-only/)
    expect(restarted.getState().workspace!.setlist.banks[0][0]).toBe(shipped.id)
    restarted.getState().clearError()
    restarted.getState().selectScene(shipped.id, true)
    restarted.getState().setDraftParam('machine.seed', 702)
    await restarted.getState().save()
    expect(restarted.getState().error).toMatch(/read-only/)
  })

  it('keeps saved revisions increasing after undoing across a previous Save', async () => {
    const { store } = await setup()
    store.getState().setDraftParam('machine.seed', 21)
    await store.getState().save()
    const revision = store.getState().draft!.revision
    store.getState().undo()
    await store.getState().save()
    expect(store.getState().draft!.revision).toBe(revision + 1)
  })

  it('captures base controls rather than modulation and never stores input or hold settings', async () => {
    const repository = new MemoryRepository()
    const store = createSceneStore(repository, { capture: captureSceneValues, apply: applySceneValues })
    await store.getState().initialize()
    useParamStore.getState().setParam('audio.gain', 2.5)
    useParamStore.getState().setParam('punch.trigger', 1)
    useParamStore.getState().setParam('machine.seed', 700)
    store.getState().captureLive()
    await store.getState().save()
    const exported = JSON.parse(store.getState().exportProject())
    expect(exported.scenes[0].values['machine.seed']).toBe(700)
    expect(Object.hasOwn(exported.scenes[0].values, 'audio.gain')).toBe(false)
    expect(Object.hasOwn(exported.scenes[0].values, 'punch.trigger')).toBe(false)
  })
})

describe('variation workflow', () => {
  it('applies one randomize as a single undo step and honors all-locked no-op', async () => {
    const { store } = await setup()
    const before = structuredClone(store.getState().draft!)
    store.getState().setDraftRandomization({ lockedDomains: ['palette', 'background'] })
    store.getState().randomizeDraft('variation')
    const after = store.getState().draft!
    expect(after.values['machine.seed']).not.toBe(before.values['machine.seed'])
    expect(after.palette).toEqual(before.palette)
    // The lock-policy edit and the randomize are two user actions: one undo
    // reverts exactly the randomize (policy stays), the second restores it.
    expect(store.getState().past).toHaveLength(2)
    store.getState().undo()
    expect(store.getState().draft!.values['machine.seed']).toBe(before.values['machine.seed'])
    expect(store.getState().draft!.randomization.lockedDomains).toEqual(['palette', 'background'])
    store.getState().undo()
    expect(store.getState().draft!.randomization.lockedDomains).toEqual([])

    store.getState().setDraftRandomization({ lockedDomains: ['object', 'motion', 'palette', 'background', 'lighting', 'fx', 'layers'] })
    const historyLength = store.getState().past.length
    store.getState().randomizeDraft('remix')
    expect(store.getState().error).toContain('unlock')
    expect(store.getState().past).toHaveLength(historyLength)
    expect(store.getState().draft!.values['machine.seed']).toBe(before.values['machine.seed'])
  })

  it('candidates try on the program and keep as a new scene without touching the draft', async () => {
    const { store } = await setup()
    const draftBefore = structuredClone(store.getState().draft!)
    store.getState().rollVariations('remix')
    expect(store.getState().candidates).toHaveLength(8)
    const candidate = store.getState().candidates![3]
    store.getState().tryCandidate(3)
    expect(captureSceneValues()['machine.seed']).toBe(candidate.scene.values['machine.seed'])
    expect(useLookStore.getState().palette.main).toBe(candidate.scene.palette.main)
    expect(store.getState().draft!.values).toEqual(draftBefore.values)

    await store.getState().keepCandidate(3)
    const project = currentProject(store.getState().workspace!)
    expect(project.scenes).toHaveLength(2)
    expect(project.scenes[1].values['machine.seed']).toBe(candidate.scene.values['machine.seed'])
    expect(store.getState().candidates).toBeNull()
    store.getState().revertCandidatePreview()
    const active = project.scenes.find((s) => s.id === project.activeSceneId)!
    expect(captureSceneValues()['machine.seed']).toBe(active.values['machine.seed'])
  })
})

describe('scene memory: a scene comes back the way it left the program', () => {
  beforeEach(() => {
    useHoldStore.getState().clear()
    usePerformanceStore.setState({
      mix: 0, manual: false, blackout: false, transition: null, pending: null,
      loadedScene: null, programSceneId: null, loadVersion: 0, ready: false, loading: false,
      lastError: null, output: { mix: 0, dip: 0, blackout: false },
    })
  })

  /** A (on air after boot) and its duplicate B, both saved. */
  async function twoScenes() {
    const { repository, store } = await setup()
    const a = store.getState().draft!
    await store.getState().duplicateScene(a.id)
    const b = store.getState().draft!
    const projectId = store.getState().workspace!.activeProjectId
    return { repository, store, a, b, projectId }
  }

  function remembered(store: ReturnType<typeof createSceneStore>, projectId: string, id: string) {
    return store.getState().memory[memoryKey(projectId, id)]?.scene
  }

  it('recalls the tweaks a scene had when another scene replaced it', async () => {
    const { store, a, b, projectId } = await twoScenes()
    useParamStore.getState().setParam('machine.seed', 4321)
    store.getState().commitProgram(store.getState().resolveTake(b))
    expect(captureSceneValues()['machine.seed']).toBe(b.values['machine.seed'])

    const back = store.getState().resolveTake(a)
    expect(back.values['machine.seed']).toBe(4321)
    expect(back.name).toBe(a.name)
    store.getState().commitProgram(back)
    expect(captureSceneValues()['machine.seed']).toBe(4321)
    // B left untouched: nothing to remember.
    expect(remembered(store, projectId, b.id)).toBeUndefined()
    expect(store.getState().resolveTake(b)).toBe(sceneOf(store, b.id))
  })

  it('remembers the look that was on air, not only the numbers', async () => {
    const { store, a, b } = await twoScenes()
    store.getState().selectScene(a.id, true)
    store.getState().setDraftLook({ palette: { main: '#123456', accent: '#010203', emission: '#abcdef' } })
    store.getState().previewDraft()
    store.getState().commitProgram(store.getState().resolveTake(b))
    expect(store.getState().resolveTake(a).palette.main).toBe('#123456')
  })

  it('keeps the memory across a reload and boots the remembered version on air', async () => {
    const { repository, store, a, b, projectId } = await twoScenes()
    useParamStore.getState().setParam('machine.seed', 4321)
    store.getState().commitProgram(store.getState().resolveTake(b))
    store.getState().commitProgram(store.getState().resolveTake(a))
    await store.getState().flushMemory()

    resetParams()
    const restarted = createSceneStore(repository)
    await restarted.getState().initialize()
    expect(remembered(restarted, projectId, a.id)?.values['machine.seed']).toBe(4321)
    expect(captureSceneValues()['machine.seed']).toBe(4321)
  })

  it('Reset forgets the memory and puts the saved version back on air when it is playing', async () => {
    const { store, a, b, projectId } = await twoScenes()
    useParamStore.getState().setParam('machine.seed', 4321)
    store.getState().commitProgram(store.getState().resolveTake(b))
    store.getState().commitProgram(store.getState().resolveTake(a))

    store.getState().resetSceneMemory(projectId, a.id)
    expect(remembered(store, projectId, a.id)).toBeUndefined()
    expect(captureSceneValues()['machine.seed']).toBe(a.values['machine.seed'])
    store.getState().commitProgram(store.getState().resolveTake(b))
    expect(remembered(store, projectId, a.id)).toBeUndefined()
  })

  it('Reset of a previewed scene leaves preview mode, since the saved version is what plays', async () => {
    const { store, a, b, projectId } = await twoScenes()
    useParamStore.getState().setParam('machine.seed', 4321)
    store.getState().commitProgram(store.getState().resolveTake(b))
    store.getState().selectScene(a.id, true)
    store.getState().previewDraft()
    expect(store.getState().previewing).toBe(true)

    store.getState().resetSceneMemory(projectId, a.id)
    expect(store.getState().previewing).toBe(false)
    expect(captureSceneValues()['machine.seed']).toBe(a.values['machine.seed'])
  })

  it('re-launching the scene on air loads it as stored instead of remembering over it', async () => {
    const { store, a, projectId } = await twoScenes()
    useParamStore.getState().setParam('machine.seed', 4321)
    store.getState().commitProgram(store.getState().resolveTake(a))
    expect(captureSceneValues()['machine.seed']).toBe(a.values['machine.seed'])
    expect(remembered(store, projectId, a.id)).toBeUndefined()
  })

  it('does not remember a variation candidate as the scene it was rolled from', async () => {
    const { store, a, b, projectId } = await twoScenes()
    store.getState().selectScene(a.id, true)
    store.getState().rollVariations('remix')
    store.getState().tryCandidate(0)
    store.getState().revertCandidatePreview()
    expect(remembered(store, projectId, a.id)).toBeUndefined()
    store.getState().commitProgram(store.getState().resolveTake(b))
    expect(remembered(store, projectId, a.id)).toBeUndefined()
  })

  it('trying a candidate and reverting brings the playing scene back with its live tweaks', async () => {
    const { store, a } = await twoScenes()
    store.getState().selectScene(a.id, true)
    useParamStore.getState().setParam('machine.seed', 4321)
    store.getState().rollVariations('remix')
    store.getState().tryCandidate(0)
    store.getState().revertCandidatePreview()
    expect(captureSceneValues()['machine.seed']).toBe(4321)
  })

  it('a kept candidate that is on air is remembered as the new scene when it leaves', async () => {
    const { store, a, b, projectId } = await twoScenes()
    store.getState().selectScene(a.id, true)
    store.getState().rollVariations('remix')
    store.getState().tryCandidate(2)
    await store.getState().keepCandidate(2)
    const kept = store.getState().draft!
    useParamStore.getState().setParam('machine.seed', 555)
    store.getState().commitProgram(store.getState().resolveTake(b))
    expect(remembered(store, projectId, kept.id)?.values['machine.seed']).toBe(555)
  })

  it('saving new values for a scene drops its memory', async () => {
    const { store, a, b, projectId } = await twoScenes()
    useParamStore.getState().setParam('machine.seed', 4321)
    store.getState().commitProgram(store.getState().resolveTake(b))
    store.getState().selectScene(a.id, true)
    store.getState().setDraftParam('machine.seed', 99)
    await store.getState().save()
    expect(remembered(store, projectId, a.id)).toBeUndefined()
    expect(store.getState().resolveTake(sceneOf(store, a.id)).values['machine.seed']).toBe(99)
  })

  it('saving the scene on air without previewing keeps the save when the scene leaves untouched', async () => {
    const { store, a, b, projectId } = await twoScenes()
    store.getState().selectScene(a.id, true)
    store.getState().setDraftParam('machine.seed', 99)
    await store.getState().save()
    // Live still shows the pre-save picture; nobody touched it on air.
    store.getState().commitProgram(store.getState().resolveTake(b))
    expect(remembered(store, projectId, a.id)).toBeUndefined()
    expect(store.getState().resolveTake(sceneOf(store, a.id)).values['machine.seed']).toBe(99)
  })

  it('keeps the memory of a scene apart from its copy with the same id in another project', async () => {
    const { store, a } = await twoScenes()
    const first = store.getState().workspace!.activeProjectId
    await store.getState().importProject(store.getState().exportProject(), true)
    const second = store.getState().workspace!.activeProjectId
    expect(second).not.toBe(first)
    useParamStore.getState().setParam('machine.seed', 4321)

    store.getState().selectProject(first, true)
    expect(remembered(store, second, a.id)?.values['machine.seed']).toBe(4321)
    expect(remembered(store, first, a.id)).toBeUndefined()
    expect(captureSceneValues()['machine.seed']).toBe(a.values['machine.seed'])
    expect(store.getState().resolveTake(a).values['machine.seed']).toBe(a.values['machine.seed'])
  })

  it('reports the scene on air with its live tweaks, and nothing for a scene that is not on air', async () => {
    const { store, a, b, projectId } = await twoScenes()
    useParamStore.getState().setParam('machine.seed', 4321)
    expect(store.getState().onAirScene(projectId, a.id)?.values['machine.seed']).toBe(4321)
    expect(store.getState().onAirScene(projectId, b.id)).toBeNull()
  })

  it('drops stored memory for scenes that no longer exist and malformed entries, without failing the load', async () => {
    const { repository, store, a, b, projectId } = await twoScenes()
    useParamStore.getState().setParam('machine.seed', 4321)
    store.getState().commitProgram(store.getState().resolveTake(b))
    await store.getState().flushMemory()
    const stored = repository.memory as { version: number; entries: unknown[] }
    stored.entries.push(
      { projectId, scene: { ...a, id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' } },
      { projectId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', scene: a },
      { projectId, scene: { id: b.id, values: 'broken' } },
    )
    const restarted = createSceneStore(repository)
    await restarted.getState().initialize()
    expect(restarted.getState().status).toBe('ready')
    expect(Object.keys(restarted.getState().memory)).toEqual([memoryKey(projectId, a.id)])
  })

  it('counts a background asset in a scene memory as in use', async () => {
    const { store, a, b } = await twoScenes()
    const assetId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    store.getState().selectScene(a.id, true)
    store.getState().setDraftLook({ background: { ...a.background, assetId } })
    store.getState().previewDraft()
    store.getState().commitProgram(store.getState().resolveTake(b))
    expect(memoryUsesAsset(store.getState().memory, assetId)).toBe(true)
    expect(memoryUsesAsset(store.getState().memory, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd')).toBe(false)
  })

  it('a pad launch takes the remembered version onto the deck', async () => {
    const { store, a, b } = await twoScenes()
    useParamStore.getState().setParam('machine.seed', 4321)
    store.getState().commitProgram(store.getState().resolveTake(b))
    mirrorToSingleton(store)
    dispatch({ type: 'scene.launch', sceneId: a.id }, 'ui')
    expect(usePerformanceStore.getState().pending?.scene.values['machine.seed']).toBe(4321)
    usePerformanceStore.getState().cancelPending()
  })

  it('going back to a scene during the fade away from it brings its tweaks back', async () => {
    const { store, a, b, projectId } = await twoScenes()
    const restore = routeSingletonTo(store)
    try {
      useParamStore.getState().setParam('machine.seed', 4321)
      const perf = () => usePerformanceStore.getState()
      perf().take(store.getState().resolveTake(b), 'crossfade', 'off', 4)
      perf().markReady()
      perf().pump(1)
      expect(perf().transition).not.toBeNull()
      // A is launched while still fading out: its memory does not exist yet.
      perf().take(store.getState().resolveTake(a), 'crossfade', 'off', 4)
      perf().pump(1000)
      expect(perf().loadedScene?.id).toBe(a.id)
      expect(perf().loadedScene?.values['machine.seed']).toBe(4321)
      perf().markReady()
      perf().pump(1001)
      perf().pump(2000)
      expect(perf().programSceneId).toBe(a.id)
      expect(captureSceneValues()['machine.seed']).toBe(4321)
      expect(remembered(store, projectId, a.id)?.values['machine.seed']).toBe(4321)
    } finally { restore() }
  })

  it('a take parked behind the fader loads the scene as it is remembered by then', async () => {
    const { store, a, b, projectId } = await twoScenes()
    useParamStore.getState().setParam('machine.seed', 4321)
    store.getState().commitProgram(store.getState().resolveTake(b))
    store.getState().commitProgram(store.getState().resolveTake(a))
    const restore = routeSingletonTo(store)
    try {
      const perf = () => usePerformanceStore.getState()
      perf().take(store.getState().resolveTake(b), 'crossfade', 'off', 4)
      perf().markReady()
      perf().setFader(0.5)
      perf().take(store.getState().resolveTake(a), 'crossfade', 'off', 4)
      expect(perf().pending?.scene.values['machine.seed']).toBe(4321)
      // Reset while the take waits: the deck must not load the forgotten tweaks.
      store.getState().resetSceneMemory(projectId, a.id)
      perf().setFader(1)
      expect(perf().loadedScene?.id).toBe(a.id)
      expect(perf().loadedScene?.values['machine.seed']).toBe(a.values['machine.seed'])
    } finally { restore() }
  })
})

/** Route the singleton (used by dispatch and the performance machine) to an
 *  isolated store, actions included, so takes reach its memory. */
function routeSingletonTo(store: ReturnType<typeof createSceneStore>): () => void {
  const original = useSceneStore.getState()
  useSceneStore.setState(store.getState(), true)
  const unsubscribe = store.subscribe((state) => useSceneStore.setState(state, true))
  return () => {
    unsubscribe()
    useSceneStore.setState(original, true)
  }
}

function sceneOf(store: ReturnType<typeof createSceneStore>, id: string) {
  return currentProject(store.getState().workspace!).scenes.find((s) => s.id === id)!
}
