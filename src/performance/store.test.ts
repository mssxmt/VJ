import { describe, expect, it, beforeEach } from 'vitest'
import { usePerformanceStore } from './store'
import { createScene } from '../scenes/defaults'
import { useLookStore } from '../scenes/look'
import { captureSceneValues } from '../control/store'

const now = () => performance.now() / 1000

async function flush(times = 6): Promise<void> {
  for (let i = 0; i < times; i++) {
    const perf = usePerformanceStore.getState()
    if (perf.pending && !perf.ready) perf.markReady()
    perf.pump(now() + i)
    await Promise.resolve()
  }
}

beforeEach(() => {
  usePerformanceStore.setState({
    mix: 0, manual: false, blackout: false, transition: null, pending: null,
    loadedScene: null, programSceneId: null, loadVersion: 0, ready: false, loading: false,
    lastError: null, output: { mix: 0, dip: 0, blackout: false },
  })
})

describe('performance transition machine', () => {
  it('a cut take loads, warms and commits onto the live surface', async () => {
    const scene = createScene('CutTarget')
    scene.values['machine.seed'] = 4711
    usePerformanceStore.getState().take(scene, 'cut')
    const parked = usePerformanceStore.getState()
    expect(parked.pending?.scene.values['machine.seed']).toBe(4711)
    expect(parked.loading).toBe(true)
    // The program surface is untouched until the deck has warmed.
    expect(captureSceneValues()['machine.seed']).not.toBe(4711)
    await flush()
    const done = usePerformanceStore.getState()
    expect(done.pending).toBeNull()
    expect(done.transition).toBeNull()
    expect(done.mix).toBe(0)
    expect(captureSceneValues()['machine.seed']).toBe(4711)
  })

  it('crossfade advances by elapsed time and dips in two halves', async () => {
    const scene = createScene('Fade')
    usePerformanceStore.getState().take(scene, 'crossfade', 'off', 4)
    usePerformanceStore.getState().markReady()
    const store = usePerformanceStore.getState()
    store.pump(now())
    expect(usePerformanceStore.getState().transition).not.toBeNull()
    // Halfway: mix ≈ 0.5
    usePerformanceStore.getState().pump(now() + (usePerformanceStore.getState().transition!.duration) / 2)
    expect(usePerformanceStore.getState().mix).toBeGreaterThan(0.4)
    expect(usePerformanceStore.getState().mix).toBeLessThan(0.6)

    const dip = createScene('Dip')
    usePerformanceStore.setState({ transition: null, pending: null, loadedScene: dip, ready: true })
    usePerformanceStore.getState().take(dip, 'dip', 'off', 2)
    usePerformanceStore.getState().markReady()
    usePerformanceStore.getState().pump(now())
    const t = usePerformanceStore.getState().transition!
    usePerformanceStore.getState().pump(t.start + t.duration * 0.25)
    expect(usePerformanceStore.getState().output.dip).toBeGreaterThan(0.4)
    expect(usePerformanceStore.getState().output.mix).toBe(0) // first half: still deck A
    usePerformanceStore.getState().pump(t.start + t.duration * 0.75)
    expect(usePerformanceStore.getState().output.dip).toBeLessThan(0.6)
    expect(usePerformanceStore.getState().output.mix).toBeGreaterThan(0.4)
    await flush(4)
    expect(usePerformanceStore.getState().output.dip).toBe(0)
    expect(usePerformanceStore.getState().mix).toBe(0)
  })

  it('mashing takes keeps only the newest pending (latest wins)', async () => {
    const a = createScene('A')
    const b = createScene('B')
    a.values['machine.seed'] = 11
    b.values['machine.seed'] = 22
    usePerformanceStore.getState().take(a, 'crossfade', 'off', 8)
    usePerformanceStore.getState().take(b, 'crossfade', 'off', 8)
    expect(usePerformanceStore.getState().pending?.scene.values['machine.seed']).toBe(22)
    await flush()
    expect(captureSceneValues()['machine.seed']).toBe(22)
  })

  it('mid-fader takes park without loading over a hot deck; the fader resolves', async () => {
    const scene = createScene('Parked')
    scene.values['machine.seed'] = 99
    usePerformanceStore.setState({ ready: true, loadedScene: createScene('Loaded'), mix: 0.5 })
    usePerformanceStore.getState().take(scene, 'crossfade')
    // Parked: no load started (loadVersion unchanged), pending present.
    expect(usePerformanceStore.getState().pending?.scene.values['machine.seed']).toBe(99)
    expect(usePerformanceStore.getState().loading).toBe(false)
    // Drag to 1: the parked take begins loading (no mid-air commit), then
    // flushes as a hard cut once warm.
    usePerformanceStore.getState().setFader(1)
    expect(usePerformanceStore.getState().mix).toBe(1)
    expect(usePerformanceStore.getState().loading).toBe(true)
    await flush()
    expect(captureSceneValues()['machine.seed']).toBe(99)
    expect(usePerformanceStore.getState().mix).toBe(0)
  })

  it('the manual fader takes over an auto transition at the current mix', async () => {
    const scene = createScene('Takeover')
    usePerformanceStore.getState().take(scene, 'crossfade', 'off', 4)
    usePerformanceStore.getState().markReady()
    usePerformanceStore.getState().pump(now())
    const t = usePerformanceStore.getState().transition!
    usePerformanceStore.getState().pump(t.start + t.duration * 0.3)
    const mixAtTakeover = usePerformanceStore.getState().mix
    usePerformanceStore.getState().setFader(0.8)
    const state = usePerformanceStore.getState()
    expect(state.transition).toBeNull()
    expect(state.manual).toBe(true)
    expect(state.mix).toBe(0.8)
    expect(mixAtTakeover).toBeGreaterThan(0)
  })

  it('cancel removes an unfired pending but not a firing transition', async () => {
    const scene = createScene('Cancel')
    usePerformanceStore.getState().take(scene, 'cut')
    usePerformanceStore.getState().cancelPending()
    expect(usePerformanceStore.getState().pending).toBeNull()

    usePerformanceStore.getState().take(scene, 'crossfade', 'off', 4)
    usePerformanceStore.getState().markReady()
    usePerformanceStore.getState().pump(now())
    usePerformanceStore.getState().cancelPending()
    expect(usePerformanceStore.getState().transition).not.toBeNull()
  })

  it('the program scene changes only on commit — a cancelled or faded-back cue leaves it on the previous scene', async () => {
    const onAir = createScene('OnAir')
    usePerformanceStore.getState().take(onAir, 'cut')
    await flush()
    expect(usePerformanceStore.getState().programSceneId).toBe(onAir.id)

    usePerformanceStore.getState().take(createScene('Cancelled'), 'cut')
    usePerformanceStore.getState().cancelPending()
    expect(usePerformanceStore.getState().programSceneId).toBe(onAir.id)

    usePerformanceStore.getState().take(createScene('FadedBack'), 'crossfade', 'off', 4)
    usePerformanceStore.getState().setFader(0.5)
    usePerformanceStore.getState().setFader(0)
    expect(usePerformanceStore.getState().pending).toBeNull()
    expect(usePerformanceStore.getState().programSceneId).toBe(onAir.id)
  })

  it('committing restores the live palette from the committed scene', async () => {
    const scene = createScene('Palette')
    scene.palette.main = '#00ff88'
    usePerformanceStore.getState().take(scene, 'cut')
    await flush()
    expect(useLookStore.getState().palette.main).toBe('#00ff88')
  })
})

describe('manual hold pauses the auto-run', () => {
  it('a taken-over pending does not restart its transition while held', async () => {
    const scene = createScene('Held')
    usePerformanceStore.getState().take(scene, 'crossfade', 'off', 2)
    usePerformanceStore.getState().markReady()
    usePerformanceStore.getState().pump(now())
    usePerformanceStore.getState().setFader(0.6)
    for (let i = 0; i < 8; i++) usePerformanceStore.getState().pump(now() + i)
    const held = usePerformanceStore.getState()
    expect(held.manual).toBe(true)
    expect(held.transition).toBeNull()
    expect(held.mix).toBe(0.6)
    expect(held.pending).not.toBeNull() // still armed
    // A fresh take re-engages the auto-run.
    usePerformanceStore.getState().take(createScene('Fresh'), 'cut')
    expect(usePerformanceStore.getState().manual).toBe(false)
    await flush()
    expect(usePerformanceStore.getState().pending).toBeNull()
  })
})
