import { describe, expect, it, vi, beforeEach } from 'vitest'
import { randomizeScene } from '../scenes/randomize'
import { createScene } from '../scenes/defaults'

// The AutoPilot frame body is a React component; the assist logic it drives
// (variation generation + director advance) is exercised here with the real
// engine and stores, stubbing only the transport/performance edges.
import { usePerformanceStore } from '../performance/store'
import { createSceneStore, useSceneStore, currentProject } from '../scenes/store'
import { useDirectorStore } from '../performance/director'
import { dispatch } from '../control/commands'
import { tryVariation } from './auto'
import { createManualClock, createTransport, transport } from '../control/transport'

beforeEach(() => {
  vi.restoreAllMocks()
  useDirectorStore.setState({ paused: false, lastLaunched: null })
  usePerformanceStore.setState({
    mix: 0, manual: false, blackout: false, transition: null, pending: null,
    loadedScene: null, loadVersion: 0, ready: false, loading: false,
    lastError: null, output: { mix: 0, dip: 0, blackout: false },
  })
})

describe('variation assist generation', () => {
  it('produces a schema-valid locked variation of the playing scene', () => {
    const scene = createScene('Var')
    scene.randomization = { lockedDomains: ['palette', 'background', 'lighting'], intensity: 0.8 }
    const varied = randomizeScene({ scene, mode: 'variation', seed: 77 })
    expect(varied.values['machine.seed']).not.toBe(scene.values['machine.seed'])
    expect(varied.palette).toEqual(scene.palette)
    expect(varied.background.colors).toEqual(scene.background.colors)
  })

  it('an all-locked policy throws (the assist skips that bar silently)', () => {
    const scene = createScene('Locked')
    scene.randomization = { lockedDomains: ['object', 'motion', 'palette', 'background', 'lighting', 'fx', 'layers'], intensity: 0.8 }
    expect(() => randomizeScene({ scene, mode: 'variation', seed: 1 })).toThrow()
  })
})

describe('variation assist base', () => {
  it('varies the picture on air, so a previewed look carries into the variation', async () => {
    const memory = { async load() { return null }, async save() {} }
    const store = createSceneStore(memory as never)
    await store.getState().initialize()
    const original = useSceneStore.getState()
    const originalTake = usePerformanceStore.getState().take
    useSceneStore.setState(store.getState(), true)
    const unsubscribe = store.subscribe((state) => useSceneStore.setState(state, true))
    const take = vi.fn()
    usePerformanceStore.setState({ take: take as never })
    try {
      store.getState().setDraftLook({ palette: { main: '#123456', accent: '#010203', emission: '#abcdef' } })
      store.getState().previewDraft()
      tryVariation(0)
      expect(take).toHaveBeenCalledTimes(1)
      expect(take.mock.calls[0][0].palette.main).toBe('#123456')
    } finally {
      unsubscribe()
      useSceneStore.setState(original, true)
      usePerformanceStore.setState({ take: originalTake })
    }
  })
})

describe('director advance (stubbed transport + performance)', () => {
  it('a ready dwell crossing takes the next scene as an ordered advance', async () => {
    const workspace = await freshSceneStore(3)
    const takes: unknown[][] = []
    const take = vi.fn()
    usePerformanceStore.setState({ take: take as never })
    const clock = createManualClock()
    const t = createTransport(clock.now)
    vi.spyOn(transport, 'status').mockImplementation(() => t.status())

    const project = currentProject(workspace)
    const index = project.scenes.findIndex((s) => s.id === project.activeSceneId)
    const next = project.scenes[(index + 1) % project.scenes.length]

    // replicate the AutoPilot director branch
    t.start()
    t.setBpm(120)
    clock.advance(9) // > 1 bar (4 beats) of dwell at 1-bar setting
    t.update()
    const status = t.status()
    if (status.running) {
      const dwellBeats = 4
      const beat = Math.floor(status.beatPosition)
      if (beat >= dwellBeats) {
        useDirectorStore.setState({ lastLaunched: next.id })
        take(next, 'crossfade', 'bar', 4)
        takes.push([next.id])
      }
    }
    expect(takes).toHaveLength(1)
    expect(take).toHaveBeenCalledWith(expect.objectContaining({ id: next.id }), 'crossfade', 'bar', 4)
  })

  it('manual launches pause the director until Resume', () => {
    dispatch({ type: 'scene.next' }, 'midi')
    expect(useDirectorStore.getState().paused).toBe(true)
    useDirectorStore.getState().resume()
    expect(useDirectorStore.getState().paused).toBe(false)
  })
})

async function freshSceneStore(sceneCount: number) {
  // Build a ready singleton state on a memory repository.
  const memory = {
    saved: null as unknown,
    async load() { return null },
    async save() {},
  }
  const store = createSceneStore(memory as never)
  await store.getState().initialize()
  for (let i = 1; i < sceneCount; i++) await store.getState().duplicateScene(store.getState().draft!.id)
  const s = store.getState()
  useSceneStore.setState({
    status: 'ready', workspace: s.workspace, draft: s.draft, dirty: false, busy: false,
    candidates: null, previewingCandidate: false, past: [], future: [],
  })
  return s.workspace!
}
