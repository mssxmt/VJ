import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applySceneValues, captureSceneValues, resetParams, useParamStore } from '../control/store'
import { createSceneStore, currentProject } from './store'
import type { SceneRepository, WorkspaceDocument } from './types'

class MemoryRepository implements SceneRepository {
  saved: WorkspaceDocument | null = null
  failure: Error | null = null
  barrier: Promise<void> | null = null

  async load() {
    return structuredClone(this.saved)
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

async function setup() {
  const repository = new MemoryRepository()
  const store = createSceneStore(repository)
  await store.getState().initialize()
  return { repository, store }
}

describe('scene editing and persistence', () => {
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
    store.getState().cutScene(id)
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
    expect(store.getState().workspace!.projects).toHaveLength(2)
    expect(store.getState().workspace!.projects[0]).toEqual(original!.projects[0])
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
