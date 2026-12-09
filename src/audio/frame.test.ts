import { describe, it, expect } from 'vitest'
import { audioFrame, decayFrame } from './frame'
import { BAND_COUNT } from './bands'

describe('audioFrame', () => {
  it('decays every band toward zero and clears onset', () => {
    for (let i = 0; i < BAND_COUNT; i++) audioFrame.bands[i] = 1
    audioFrame.onset = true
    decayFrame(audioFrame, 0.5)
    for (let i = 0; i < BAND_COUNT; i++) expect(audioFrame.bands[i]).toBeLessThan(1)
    expect(audioFrame.onset).toBe(false)
  })

  it('has BAND_COUNT band slots', () => {
    expect(audioFrame.bands.length).toBe(BAND_COUNT)
  })

})

describe('no-input decay', () => {
  it('decays envelopes with elapsed time instead of freezing stale values', async () => {
    const { audioEngine } = await import('./engine')
    audioFrame.onset = true
    audioFrame.onsetEnv = 1
    audioFrame.rms = 0.8
    audioEngine.update(0)
    // Step like the renderer (per-frame); dt is clamped to 0.1s per call so a
    // single big jump must not teleport the envelope to zero either.
    for (let t = 1 / 60; t <= 0.5; t += 1 / 60) audioEngine.update(t)
    expect(audioFrame.onset).toBe(false)
    expect(audioFrame.onsetEnv).toBeLessThan(0.06)
    expect(audioFrame.rms).toBeLessThan(0.05)
    // one long-gap call alone decays only one clamped dt's worth
    audioFrame.onsetEnv = 1
    audioEngine.update(10)
    expect(audioFrame.onsetEnv).toBeGreaterThan(0)
    expect(audioFrame.onsetEnv).toBeLessThan(1)
  })
})
