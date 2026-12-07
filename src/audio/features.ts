// Pure audio feature extraction. No DOM / Web Audio / three / React imports.
import { SPECTRUM_MAX_HZ, SPECTRUM_MIN_HZ } from './bands'

/** RMS of time-domain samples in [-1, 1]. */
export function computeRms(timeData: Float32Array): number {
  let sum = 0
  for (let i = 0; i < timeData.length; i++) sum += timeData[i] * timeData[i]
  return Math.sqrt(sum / timeData.length)
}

/**
 * Average normalized magnitude over a frequency band. Half-open bin convention
 * [floor(fromHz/binHz), floor(toHz/binHz)): the upper-boundary bin belongs to
 * the next band, so adjacent bands (sharing toHz_i == fromHz_{i+1}) never
 * double-count an FFT bin.
 */
export function bandLevel(
  freqData: Float32Array,
  sampleRate: number,
  fftSize: number,
  fromHz: number,
  toHz: number,
): number {
  const binHz = sampleRate / fftSize
  const from = Math.max(0, Math.floor(fromHz / binHz))
  const to = Math.min(freqData.length, Math.floor(toHz / binHz))
  if (to <= from) return 0
  let sum = 0
  for (let i = from; i < to; i++) sum += freqData[i]
  return sum / (to - from)
}

export interface FluxResult {
  onset: boolean
  /** Raw positive spectral flux this frame. */
  flux: number
}

/**
 * Onset detector via positive spectral flux with an adaptive threshold
 * (mean + sensitivity * stddev over a sliding history window).
 * A refractory period prevents machine-gun retriggers.
 */
export class SpectralFlux {
  private prev: Float32Array
  private history: number[] = []
  private cooldown = 0
  private historySize: number
  private refractoryFrames: number
  constructor(
    bins: number,
    historySize = 43, // ~0.7s at 60fps
    refractoryFrames = 6,
  ) {
    this.prev = new Float32Array(bins)
    this.historySize = historySize
    this.refractoryFrames = refractoryFrames
  }

  /** Clear detection state (source switches reuse the detector; the old
   *  spectrum's delta against the new source would fire a phantom onset). */
  reset(): void {
    this.prev.fill(0)
    this.history.length = 0
    this.cooldown = 0
  }

  update(freqData: Float32Array, sensitivity: number): FluxResult {
    let flux = 0
    for (let i = 0; i < freqData.length; i++) {
      const d = freqData[i] - this.prev[i]
      if (d > 0) flux += d
      this.prev[i] = freqData[i]
    }
    const mean = this.history.reduce((a, b) => a + b, 0) / (this.history.length || 1)
    const variance =
      this.history.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (this.history.length || 1)
    const threshold = mean + sensitivity * Math.sqrt(variance)
    const enough = this.history.length >= 10
    const onset = enough && this.cooldown === 0 && flux > threshold && flux > 0.01
    this.history.push(flux)
    if (this.history.length > this.historySize) this.history.shift()
    if (onset) this.cooldown = this.refractoryFrames
    else if (this.cooldown > 0) this.cooldown--
    return { onset, flux }
  }
}

/**
 * Fill `out` with a log-spaced spectrum between SPECTRUM_MIN_HZ and
 * SPECTRUM_MAX_HZ. Each output bin averages the FFT bins it covers; narrow
 * low bins (fewer FFT bins than outputs) sample the nearest bin instead of
 * reading as zero. A gentle tilt lifts the highs, which otherwise sit far
 * below the lows in normalized dB and would never move a visual.
 */
export function spectrumBins(freqData: Float32Array, sampleRate: number, fftSize: number, out: Float32Array): void {
  const binHz = sampleRate / fftSize
  const n = out.length
  const ratio = Math.pow(SPECTRUM_MAX_HZ / SPECTRUM_MIN_HZ, 1 / n)
  let lo = SPECTRUM_MIN_HZ
  for (let i = 0; i < n; i++) {
    const hi = lo * ratio
    const from = Math.min(freqData.length - 1, Math.max(0, Math.floor(lo / binHz)))
    const to = Math.min(freqData.length, Math.max(from + 1, Math.floor(hi / binHz)))
    let sum = 0
    for (let k = from; k < to; k++) sum += freqData[k]
    const tilt = 1 + (i / n) * 0.35
    out[i] = Math.min(1, (sum / (to - from)) * tilt)
    lo = hi
  }
}
