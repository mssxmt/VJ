import { describe, expect, it, beforeEach, vi } from 'vitest'
import { dispatch } from './commands'
import { createManualClock, createTransport, transport } from './transport'
import { useParamStore, resetParams } from './store'
import { useMacroStore } from './macros'
import { usePerformanceStore } from '../performance/store'
import { createSceneStore, currentProject, useSceneStore } from '../scenes/store'
import type { SceneRepository, WorkspaceDocument } from '../scenes/types'

class MemoryRepository implements SceneRepository {
  saved: WorkspaceDocument | null = null
  async load() { return this.saved ? structuredClone(this.saved) : null }
  async save(workspace: WorkspaceDocument) { this.saved = structuredClone(workspace) }
}

/** The dispatcher talks to the singleton store; tests install a ready state
 *  built on a memory repository (the singleton's IndexedDB repo cannot run
 *  under node). */
async function readyStore() {
  const store = createSceneStore(new MemoryRepository())
  await store.getState().initialize()
  const s = store.getState()
  useSceneStore.setState({
    status: 'ready', workspace: s.workspace, draft: s.draft, dirty: false,
    busy: false, error: null, controlMode: 'live', previewing: false,
    past: [], future: [], deletedScene: null, pendingRecovery: null,
    candidates: null, previewingCandidate: false,
  })
  return { store, getState: () => useSceneStore.getState() }
}

describe('command dispatch', () => {
  beforeEach(() => {
    resetParams()
  })

  it('parameter.set writes through the param store and rejects unknown ids', () => {
    expect(dispatch({ type: 'parameter.set', id: 'machine.seed', value: 777 }, 'midi').status).toBe('accepted')
    expect(useParamStore.getState().values['machine.seed']).toBe(777)
    expect(dispatch({ type: 'parameter.set', id: 'nope.nope', value: 1 }, 'midi').status).toBe('rejected')
  })

  it('punch.hold drives the momentary trigger', () => {
    dispatch({ type: 'punch.hold', pressed: true }, 'keyboard')
    expect(useParamStore.getState().values['punch.trigger']).toBe(1)
    dispatch({ type: 'punch.hold', pressed: false }, 'keyboard')
    expect(useParamStore.getState().values['punch.trigger']).toBe(0)
  })

  it('scene.launch switches the program scene; scene.next wraps; single scene is a noop', async () => {
    const { store, getState } = await readyStore()
    const first = currentProject(getState().workspace!).scenes[0]
    await store.getState().duplicateScene(first.id)
    const second = currentProject(store.getState().workspace!).scenes[1]
    useSceneStore.setState({ workspace: store.getState().workspace, draft: store.getState().draft })

    expect(dispatch({ type: 'scene.launch', sceneId: second.id }, 'midi').status).toBe('accepted')
    expect(currentProject(getState().workspace!).activeSceneId).toBe(second.id)
    dispatch({ type: 'scene.next' }, 'keyboard')
    expect(currentProject(getState().workspace!).activeSceneId).toBe(first.id) // wrapped
    dispatch({ type: 'scene.launch', sceneId: '00000000-0000-4000-8000-000000000000' }, 'midi')
    expect(currentProject(getState().workspace!).activeSceneId).toBe(first.id) // rejected, unchanged
  })

  it('quantized scene.launch fires exactly once at the beat boundary', async () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    vi.spyOn(transport, 'reserve').mockImplementation((q, fn) => t.reserve(q, fn))
    try {
      const { store } = await readyStore()
      const first = currentProject(useSceneStore.getState().workspace!).scenes[0]
      await store.getState().duplicateScene(first.id)
      const second = currentProject(store.getState().workspace!).scenes[1]
      useSceneStore.setState({ workspace: store.getState().workspace, draft: store.getState().draft })

      t.start()
      t.setBpm(60)
      clock.advance(0.1)
      t.update()
      const result = dispatch({ type: 'scene.launch', sceneId: second.id, quantize: 'bar' }, 'midi')
      expect(result.status).toBe('pending')
      expect(currentProject(useSceneStore.getState().workspace!).activeSceneId).toBe(first.id)
      clock.advance(3.8) // beat 3.9 — just before bar 4
      t.update()
      expect(currentProject(useSceneStore.getState().workspace!).activeSceneId).toBe(first.id)
      clock.advance(0.2) // beat 4.1 — crossed
      t.update()
      expect(currentProject(useSceneStore.getState().workspace!).activeSceneId).toBe(second.id)
      clock.advance(4)
      t.update() // no double fire
      expect(currentProject(useSceneStore.getState().workspace!).activeSceneId).toBe(second.id)
    } finally {
      vi.restoreAllMocks()
    }
  })
})

describe('slot and bank commands', () => {
  it('slot.launch resolves pads through the setlist; empty pads are noops', async () => {
    const { store } = await readyStore()
    const first = currentProject(useSceneStore.getState().workspace!).scenes[0]
    await store.getState().duplicateScene(first.id)
    const second = currentProject(store.getState().workspace!).scenes[1]
    const ws = store.getState().workspace!
    useSceneStore.setState({
      workspace: {
        ...ws,
        setlist: { banks: (() => { const b = Array.from({ length: 16 }, () => new Array<string | null>(16).fill(null)); b[2][4] = second.id; return b })() },
      },
    })
    const empty = dispatch({ type: 'slot.launch', bank: 0, slot: 0 }, 'midi')
    expect(empty.status).toBe('noop')
    const hit = dispatch({ type: 'slot.launch', bank: 2, slot: 4 }, 'midi')
    expect(hit.status).toBe('accepted')
    expect(usePerformanceStore.getState().pending?.scene.id).toBe(second.id)
  })

  it('a pad holding another project\'s scene still launches without touching this project\'s playing scene', async () => {
    const { store } = await readyStore()
    const ws = store.getState().workspace!
    const here = currentProject(ws)
    const other = ws.projects.find((p) => p.id !== here.id)!
    const foreign = other.scenes[1]
    const banks = Array.from({ length: 16 }, () => new Array<string | null>(16).fill(null))
    banks[1][2] = foreign.id
    useSceneStore.setState({ workspace: { ...ws, setlist: { banks } }, error: null })

    const result = dispatch({ type: 'slot.launch', bank: 1, slot: 2 }, 'midi')
    expect(result.status).toBe('accepted')
    expect(usePerformanceStore.getState().pending?.scene.id).toBe(foreign.id)
    expect(currentProject(useSceneStore.getState().workspace!).activeSceneId).toBe(here.activeSceneId)
    expect(useSceneStore.getState().error).toBeNull()
    // Quantized launches validate the target up front with the same lookup.
    expect(dispatch({ type: 'scene.launch', sceneId: foreign.id, quantize: 'bar' }, 'midi').reason).not.toBe('Scene not found')
  })

  it('bank.next/previous wrap within 16 banks', () => {
    const perf = usePerformanceStore.getState()
    perf.setBank(0)
    dispatch({ type: 'bank.previous' }, 'keyboard')
    expect(usePerformanceStore.getState().currentBank).toBe(15)
    dispatch({ type: 'bank.next' }, 'keyboard')
    expect(usePerformanceStore.getState().currentBank).toBe(0)
  })
})

describe('macro commands', () => {
  it('macro.set moves live macro values', () => {
    expect(dispatch({ type: 'macro.set', index: 3, value01: 0.9 }, 'midi').status).toBe('accepted')
    expect(useMacroStore.getState().values[3]).toBeCloseTo(0.9, 5)
  })
})
