import { describe, it, expect } from 'vitest'
import { computeRms, bandLevel, SpectralFlux, spectrumBins } from './features'

describe('computeRms', () => {
  it('is 0 for silence and ~0.707 for a full-scale sine', () => {
    expect(computeRms(new Float32Array(1024))).toBe(0)
    const sine = new Float32Array(1024)
    for (let i = 0; i < sine.length; i++) sine[i] = Math.sin((i / sine.length) * Math.PI * 2 * 8)
    expect(computeRms(sine)).toBeCloseTo(Math.SQRT1_2, 2)
  })
})

describe('bandLevel', () => {
  // freqData is normalized magnitudes [0,1] per bin; binHz = sampleRate / fftSize
  it('averages only the bins inside the Hz range', () => {
    const freq = new Float32Array(512).fill(0)
    freq[10] = 1 // with binHz ~46.9 (48000/1024), bin 10 ≈ 469 Hz
    const level = bandLevel(freq, 48000, 1024, 400, 600)
    expect(level).toBeGreaterThan(0)
    expect(bandLevel(freq, 48000, 1024, 5000, 10000)).toBe(0)
  })

  it('uses a half-open bin range so adjacent bands share no bin', () => {
    // binHz = 48000/1024 = 46.875. Band boundary at BAND_DEFS[0].toHz = 52 Hz
    // -> boundary bin = floor(52 / 46.875) = 1. With half-open [from, to),
    // bin 1 belongs to the UPPER band only.
    const freq = new Float32Array(512).fill(0)
    freq[1] = 1
    expect(bandLevel(freq, 48000, 1024, 20, 52)).toBe(0) // lower band: bin 1 excluded
    expect(bandLevel(freq, 48000, 1024, 52, 136)).toBeGreaterThan(0) // upper band: bin 1 included
  })
})

describe('SpectralFlux', () => {
  it('fires an onset on a sudden spectral jump, not on steady state', () => {
    const flux = new SpectralFlux(64)
    const quiet = new Float32Array(64).fill(0.05)
    const loud = new Float32Array(64).fill(0.9)
    // establish steady baseline
    for (let i = 0; i < 30; i++) expect(flux.update(quiet, 1.5).onset).toBe(false)
    // sudden jump -> onset
    expect(flux.update(loud, 1.5).onset).toBe(true)
    // sustained loud is not a new onset
    expect(flux.update(loud, 1.5).onset).toBe(false)
  })
})

describe('SpectralFlux.reset', () => {
  it('clears history so a source switch cannot phantom-fire', () => {
    const flux = new SpectralFlux(16)
    const loud = new Float32Array(16).fill(0.9)
    const quiet = new Float32Array(16).fill(0.05)
    for (let i = 0; i < 12; i++) flux.update(quiet, 1.5)
    flux.reset()
    // First frame after reset: not enough history → no onset, even though the
    // spectrum jumped.
    expect(flux.update(loud, 1.5).onset).toBe(false)
  })
})

describe('spectrumBins', () => {
  it('maps a loud low tone to the low end and leaves the highs quiet', () => {
    const sr = 48000
    const fft = 2048
    const mags = new Float32Array(fft / 2)
    const binHz = sr / fft
    mags[Math.round(60 / binHz)] = 0.9 // 60 Hz tone
    const out = new Float32Array(48)
    spectrumBins(mags, sr, fft, out)
    const lowPeak = Math.max(...out.slice(0, 12))
    const highPeak = Math.max(...out.slice(36))
    expect(lowPeak).toBeGreaterThan(0.5)
    expect(highPeak).toBe(0)
  })

  it('never reads outside the FFT and stays within 0..1', () => {
    const mags = new Float32Array(1024).fill(1)
    const out = new Float32Array(48)
    spectrumBins(mags, 44100, 2048, out)
    for (const v of out) {
      expect(v).toBeGreaterThan(0)
      expect(v).toBeLessThanOrEqual(1)
    }
  })
})
