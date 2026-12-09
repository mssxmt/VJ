import { describe, expect, it } from 'vitest'
import { ccToggleSteps, defaultModeFor } from './midi'
import { getParam } from '../control/params'

describe('MIDI binding defaults', () => {
  it('a pad learned onto a selector steps it instead of picking by velocity', () => {
    expect(defaultModeFor({ kind: 'param', id: 'machine.pattern' }, 'note')).toBe('toggle')
    expect(defaultModeFor({ kind: 'param', id: 'camera.mode' }, 'note')).toBe('toggle')
    // a knob on the same selector still sweeps it
    expect(defaultModeFor({ kind: 'param', id: 'machine.pattern' }, 'cc')).toBe('absolute')
    // continuous params stay absolute on both
    expect(defaultModeFor({ kind: 'param', id: 'effects.bloom' }, 'note')).toBe('absolute')
    expect(defaultModeFor({ kind: 'param', id: 'effects.kickFlash' }, 'note')).toBe('toggle')
  })

  it('a CC toggle steps a selector once per press, but follows every crossing for on/off params', () => {
    const pattern = getParam('machine.pattern')
    expect(ccToggleSteps(pattern, false, true)).toBe(true)
    expect(ccToggleSteps(pattern, true, false)).toBe(false)
    const flash = getParam('effects.kickFlash')
    expect(ccToggleSteps(flash, false, true)).toBe(true)
    expect(ccToggleSteps(flash, true, false)).toBe(true)
    expect(ccToggleSteps(flash, true, true)).toBe(false)
  })
})
