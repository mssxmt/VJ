// Typed command entry point: keyboard, MIDI, UI and automation all mutate
// performance state through dispatch() — never by calling stores directly.
// Immediate commands run now; quantized ones ride the transport and fire
// exactly once at their beat/bar boundary.
import { useParamStore } from './store'
import { transport, type Quantize } from './transport'
import { useSceneStore, currentProject } from '../scenes/store'
import type { RandomizeMode } from '../scenes/randomize'

export type CommandSource = 'ui' | 'keyboard' | 'midi' | 'auto'

export type Command =
  | { type: 'scene.launch'; sceneId: string; quantize?: Quantize }
  | { type: 'scene.next'; quantize?: Quantize }
  | { type: 'scene.previous'; quantize?: Quantize }
  | { type: 'parameter.set'; id: string; value: number }
  | { type: 'punch.hold'; pressed: boolean }
  | { type: 'transport.tap' }
  | { type: 'transport.start' }
  | { type: 'transport.stop' }
  | { type: 'variation.generate'; mode: RandomizeMode }

export interface CommandResult {
  status: 'accepted' | 'pending' | 'noop' | 'rejected'
  reason?: string
}

function launchScene(sceneId: string): CommandResult {
  const state = useSceneStore.getState()
  if (state.status !== 'ready' || !state.workspace) return { status: 'rejected', reason: 'Scene library is not ready' }
  if (state.busy) return { status: 'rejected', reason: 'A library change is still being saved' }
  const project = currentProject(state.workspace)
  const scene = project.scenes.find((s) => s.id === sceneId)
  if (!scene) return { status: 'rejected', reason: 'Scene not found' }
  state.cutScene(sceneId)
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
  return launchScene(project.scenes[next].id)
}

function executeImmediate(command: Command): CommandResult {
  switch (command.type) {
    case 'scene.launch':
      return launchScene(command.sceneId)
    case 'scene.next':
      return stepScene(1)
    case 'scene.previous':
      return stepScene(-1)
    case 'parameter.set': {
      try {
        useParamStore.getState().setParam(command.id, command.value)
      } catch (error) {
        return { status: 'rejected', reason: error instanceof Error ? error.message : String(error) }
      }
      return { status: 'accepted' }
    }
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

/** Dispatch one command. Quantized scene commands return 'pending' and fire
 *  via transport.update() at their boundary. */
export function dispatch(command: Command, _source: CommandSource = 'ui'): CommandResult {
  const quantize = (command as { quantize?: Quantize }).quantize ?? 'off'
  const quantizable = command.type === 'scene.launch' || command.type === 'scene.next' || command.type === 'scene.previous'
  if (quantizable && quantize !== 'off') {
    // Validate now so a bad sceneId rejects immediately, not at the boundary.
    if (command.type === 'scene.launch') {
      const state = useSceneStore.getState()
      if (state.status !== 'ready' || !state.workspace) return { status: 'rejected', reason: 'Scene library is not ready' }
      const project = currentProject(state.workspace)
      if (!project.scenes.some((scene) => scene.id === command.sceneId)) {
        return { status: 'rejected', reason: 'Scene not found' }
      }
    }
    const fired = transport.reserve(quantize, () => {
      executeImmediate({ ...command, quantize: 'off' } as Command)
    })
    return fired ? { status: 'pending' } : { status: 'rejected', reason: 'Transport not running' }
  }
  return executeImmediate(command)
}
