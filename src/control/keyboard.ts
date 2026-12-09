// Keyboard performance controls. Every action routes through the shared
// command dispatcher (source 'keyboard') so UI/MIDI/AUTO behave identically.
// UI-only keys ('h' hide, 'f' fullscreen) stay in the UI layer.
import { dispatch } from './commands'
import { usePerformanceStore } from '../performance/store'
import { PATTERN_COUNT } from '../machine/patterns'

function slotLaunch(slot: number): boolean {
  const bank = usePerformanceStore.getState().currentBank
  return dispatch({ type: 'slot.launch', bank, slot }, 'keyboard').status === 'accepted'
}
import { useParamStore } from './store'
import { getParam } from './params'

/** Toggle a param between 0 and its default (or 1 when the default is 0). */
function toggleParam(id: string): boolean {
  const s = useParamStore.getState()
  return dispatch({ type: 'parameter.set', id, value: s.values[id] > 0 ? 0 : getParam(id).default || 1 }, 'keyboard').status === 'accepted'
}

/** Step machine.pattern through every pattern, wrapping at both ends. */
function cyclePattern(step: number): boolean {
  const current = Math.round(useParamStore.getState().values['machine.pattern'])
  const value = (((current + step) % PATTERN_COUNT) + PATTERN_COUNT) % PATTERN_COUNT
  return dispatch({ type: 'parameter.set', id: 'machine.pattern', value }, 'keyboard').status === 'accepted'
}

/** Handle a key press. Returns true if the key was consumed. */
export function handleKey(key: string): boolean {
  const s = useParamStore.getState()
  switch (key) {
    case ' ':
      return dispatch({ type: 'parameter.set', id: 'auto.master', value: s.values['auto.master'] > 0.5 ? 0 : 1 }, 'keyboard').status === 'accepted'
    case 'r': {
      // Re-roll until the seed actually changes so the machine always regenerates.
      let seed = s.values['machine.seed']
      while (seed === s.values['machine.seed']) seed = Math.floor(Math.random() * 9999)
      return dispatch({ type: 'parameter.set', id: 'machine.seed', value: seed }, 'keyboard').status === 'accepted'
    }
    case 'g':
      return toggleParam('effects.glitch')
    case 'b':
      return toggleParam('effects.bloom')
    case 'e':
      return toggleParam('effects.empBeam')
    case 'p':
      return cyclePattern(1)
    case 'P':
      return cyclePattern(-1)
    case 't':
      return toggleParam('hud.visible')
    case 'o':
      // Punch-in hold: press starts push+fisheye
      return dispatch({ type: 'punch.hold', pressed: true }, 'keyboard').status === 'accepted'
    case '1':
    case '2':
    case '3':
    case '4':
    case '5':
    case '6':
    case '7':
    case '8':
    case '9':
      // P08: digits launch the current bank's pads (seed presets moved out —
      // regenerate with R or vary with the variation tray).
      return slotLaunch(Number(key) - 1)
    case '[':
      return dispatch({ type: 'bank.previous' }, 'keyboard').status === 'accepted'
    case ']':
      return dispatch({ type: 'bank.next' }, 'keyboard').status === 'accepted'
    default:
      return false
  }
}

/** Handle a key release (hold-style controls). Returns true if consumed. */
export function handleKeyUp(key: string): boolean {
  if (key === 'o') {
    return dispatch({ type: 'punch.hold', pressed: false }, 'keyboard').status === 'accepted'
  }
  return false
}
