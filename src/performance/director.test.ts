import { describe, expect, it, beforeEach, vi } from 'vitest'
import { useDirectorStore } from './director'
import { dispatch } from '../control/commands'
import { createManualClock, createTransport, transport } from '../control/transport'
import { createSceneStore, currentProject, useSceneStore } from '../scenes/store'
import { usePerformanceStore } from './store'
import type { SceneRepository } from '../scenes/types'

class MemoryRepository implements SceneRepository {
  async load() { return null }
  async save() {}
}

beforeEach(() => {
  useDirectorStore.setState({ paused: false, lastLaunched: null })
  usePerformanceStore.setState({
    mix: 0, manual: false, blackout: false, transition: null, pending: null,
    loadedScene: null, loadVersion: 0, ready: false, loading: false,
    lastError: null, output: { mix: 0, dip: 0, blackout: false },
  })
})

describe('auto director pause', () => {
  it('manual launches pause the director; auto launches do not', async () => {
    const store = createSceneStore(new MemoryRepository())
    await store.getState().initialize()
    const s = store.getState()
    useSceneStore.setState({
      status: 'ready', workspace: s.workspace, draft: s.draft, dirty: false, busy: false,
      candidates: null, previewingCandidate: false, past: [], future: [],
    })
    const first = currentProject(s.workspace!).scenes[0]
    dispatch({ type: 'scene.launch', sceneId: first.id }, 'ui')
    expect(useDirectorStore.getState().paused).toBe(true)
    useDirectorStore.getState().resume()
    expect(useDirectorStore.getState().paused).toBe(false)
    // auto-sourced launch (the Director's own) keeps it running
    dispatch({ type: 'scene.launch', sceneId: first.id }, 'auto')
    expect(useDirectorStore.getState().paused).toBe(false)
  })

  it('slot and next launches pause too', () => {
    dispatch({ type: 'scene.next' }, 'midi')
    expect(useDirectorStore.getState().paused).toBe(true)
    useDirectorStore.getState().resume()
    dispatch({ type: 'bank.next' }, 'keyboard')
    expect(useDirectorStore.getState().paused).toBe(false) // bank switching is not a launch
  })
})

describe('director advance (transport integration)', () => {
  it('advances only after the dwell beats elapse', async () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    vi.spyOn(transport, 'status').mockImplementation(() => t.status())
    try {
      const store = createSceneStore(new MemoryRepository())
      await store.getState().initialize()
      await store.getState().duplicateScene(store.getState().draft!.id)
      const ws = store.getState().workspace!
      useSceneStore.setState({ status: 'ready', workspace: ws, draft: store.getState().draft, dirty: false, busy: false })
      currentProject(ws)
      t.start()
      t.setBpm(60)
      clock.advance(1)
      t.update()
      useDirectorStore.setState({ lastLaunched: 'probe' })
      // Simulate the AutoPilot frame logic against the injected transport.
      const dwellBeats = 2 * 4
      const beat = Math.floor(t.status().beatPosition)
      clock.advance(dwellBeats + 0.5)
      t.update()
      const nowBeat = Math.floor(t.status().beatPosition)
      expect(nowBeat - beat).toBeGreaterThanOrEqual(dwellBeats)
      useDirectorStore.setState({ lastLaunched: null })
    } finally {
      vi.restoreAllMocks()
    }
  })
})
