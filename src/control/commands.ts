// Typed command entry point: keyboard, MIDI, UI and automation all mutate
// performance state through dispatch() — never by calling stores directly.
// Immediate commands run now; quantized ones ride the transport and fire
// exactly once at their beat/bar boundary.
import { useParamStore } from './store'
import { transport, type Quantize } from './transport'
import { useMacroStore } from './macros'
import { useSceneStore, currentProject, findScene } from '../scenes/store'
import { usePerformanceStore } from '../performance/store'
import { noteManualLaunch } from '../performance/director'
import type { RandomizeMode } from '../scenes/randomize'

export type CommandSource = 'ui' | 'keyboard' | 'midi' | 'auto'

export type Command =
  | { type: 'scene.launch'; sceneId: string; quantize?: Quantize }
  | { type: 'slot.launch'; bank: number; slot: number; quantize?: Quantize }
  | { type: 'scene.next'; quantize?: Quantize }
  | { type: 'scene.previous'; quantize?: Quantize }
  | { type: 'bank.next' }
  | { type: 'bank.previous' }
  | { type: 'parameter.set'; id: string; value: number }
  | { type: 'macro.set'; index: number; value01: number }
  | { type: 'crossfade.set'; value01: number }
  | { type: 'blackout.set'; on: boolean }
  | { type: 'punch.hold'; pressed: boolean }
  | { type: 'transport.tap' }
  | { type: 'transport.start' }
  | { type: 'transport.stop' }
  | { type: 'variation.generate'; mode: RandomizeMode }

export interface CommandResult {
  status: 'accepted' | 'pending' | 'noop' | 'rejected'
  reason?: string
}

function findSceneById(sceneId: string) {
  const state = useSceneStore.getState()
  if (state.status !== 'ready' || !state.workspace) return null
  return findScene(state.workspace, sceneId)
}

const LAUNCH_COMMANDS: Record<string, true> = {
  'scene.launch': true, 'slot.launch': true, 'scene.next': true, 'scene.previous': true,
}

function launchSceneDoc(sceneId: string, quantize: Quantize): CommandResult {
  const state = useSceneStore.getState()
  if (state.status !== 'ready' || !state.workspace) return { status: 'rejected', reason: 'Scene library is not ready' }
  if (state.busy) return { status: 'rejected', reason: 'A library change is still being saved' }
  const found = findSceneById(sceneId)
  if (!found) return { status: 'rejected', reason: 'Scene not found' }
  const { scene, project } = found
  const armed = usePerformanceStore.getState()
  const kind = armed.armedKind
  const effectiveQuantize = quantize !== 'off' ? quantize : armed.armedQuantize
  // The library tracks the playing scene; the performance machine drives the
  // program output and commits back onto the live stores when it lands. A
  // scene from another project plays without becoming this project's
  // "playing" scene (that id must exist in the project).
  if (project.id === state.workspace.activeProjectId) state.cutScene(scene.id)
  usePerformanceStore.getState().take(state.resolveTake(scene), kind, effectiveQuantize)
  return { status: 'accepted' }
}

function stepScene(direction: 1 | -1): CommandResult {
  const state = useSceneStore.getState()
  if (state.status !== 'ready' || !state.workspace) return { status: 'rejected', reason: 'Scene library is not ready' }
  const project = currentProject(state.workspace)
  const index = project.scenes.findIndex((scene) => scene.id === project.activeSceneId)
  if (index < 0) return { status: 'rejected', reason: 'Playing scene not found' }
  if (project.scenes.length < 2) return { status: 'noop', reason: 'Only one scene in the project' }
  const next = (index + direction + project.scenes.length) % project.scenes.length
  return launchSceneDoc(project.scenes[next].id, 'off')
}

function slotSceneId(bank: number, slot: number): string | null {
  const state = useSceneStore.getState()
  if (state.status !== 'ready' || !state.workspace) return null
  return state.workspace.setlist.banks[bank]?.[slot] ?? null
}

function executeImmediate(command: Command): CommandResult {
  switch (command.type) {
    case 'scene.launch':
      return launchSceneDoc(command.sceneId, command.quantize ?? 'off')
    case 'slot.launch': {
      const sceneId = slotSceneId(command.bank, command.slot)
      if (!sceneId) return { status: 'noop', reason: 'Empty pad' }
      return launchSceneDoc(sceneId, command.quantize ?? 'off')
    }
    case 'scene.next':
      return stepScene(1)
    case 'scene.previous':
      return stepScene(-1)
    case 'bank.next': {
      const perf = usePerformanceStore.getState()
      perf.setBank((perf.currentBank + 1) % 16)
      return { status: 'accepted' }
    }
    case 'bank.previous': {
      const perf = usePerformanceStore.getState()
      perf.setBank((perf.currentBank + 15) % 16)
      return { status: 'accepted' }
    }
    case 'parameter.set': {
      try {
        useParamStore.getState().setParam(command.id, command.value)
      } catch (error) {
        return { status: 'rejected', reason: error instanceof Error ? error.message : String(error) }
      }
      return { status: 'accepted' }
    }
    case 'macro.set':
      useMacroStore.getState().setMacro(command.index, command.value01)
      return { status: 'accepted' }
    case 'crossfade.set':
      usePerformanceStore.getState().setFader(command.value01)
      return { status: 'accepted' }
    case 'blackout.set':
      usePerformanceStore.getState().setBlackout(command.on)
      return { status: 'accepted' }
    case 'punch.hold':
      useParamStore.getState().setParam('punch.trigger', command.pressed ? 1 : 0)
      return { status: 'accepted' }
    case 'transport.tap':
      transport.tap()
      return { status: 'accepted' }
    case 'transport.start':
      transport.start()
      return { status: 'accepted' }
    case 'transport.stop':
      transport.stop()
      return { status: 'accepted' }
    case 'variation.generate': {
      const state = useSceneStore.getState()
      if (state.status !== 'ready') return { status: 'rejected', reason: 'Scene library is not ready' }
      state.randomizeDraft(command.mode)
      return state.error ? { status: 'rejected', reason: state.error } : { status: 'accepted' }
    }
  }
}

const QUANTIZABLE: Record<string, true> = {
  'scene.launch': true, 'slot.launch': true, 'scene.next': true, 'scene.previous': true,
}

/** Dispatch one command. Quantized scene commands return 'pending' and fire
 *  via transport.update() at their boundary. */
export function dispatch(command: Command, source: CommandSource = 'ui'): CommandResult {
  // A performer's launch always outranks the Director: pause it (explicit
  // Resume re-enables). The Director's own launches arrive as 'auto'.
  if (LAUNCH_COMMANDS[command.type] === true && source !== 'auto') noteManualLaunch()
  const quantize = (command as { quantize?: Quantize }).quantize ?? 'off'
  if (QUANTIZABLE[command.type] === true && quantize !== 'off') {
    // Validate now so a bad target rejects immediately, not at the boundary.
    if (command.type === 'scene.launch') {
      if (!findSceneById(command.sceneId)) return { status: 'rejected', reason: 'Scene not found' }
    }
    if (command.type === 'slot.launch' && !slotSceneId(command.bank, command.slot)) {
      return { status: 'noop', reason: 'Empty pad' }
    }
    const fired = transport.reserve(quantize, () => {
      executeImmediate({ ...command, quantize: 'off' } as Command)
    })
    return fired ? { status: 'pending' } : { status: 'rejected', reason: 'Transport not running' }
  }
  return executeImmediate(command)
}
