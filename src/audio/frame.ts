// Shared mutable audio frame. No DOM / three / React imports.

import { BAND_COUNT, SPECTRUM_BINS } from './bands'

/** Mutable per-frame audio features. Read directly inside useFrame — never via React state. */
export interface AudioFrame {
  rms: number
  /** Per-band levels (length BAND_COUNT), smoothed fast-attack/slow-release. */
  bands: number[]
  /** Log-spaced spectrum (SPECTRUM_BINS, 0..1, same smoothing as bands) for
   *  visuals that draw the spectrum itself (spectrum ring, terrain). */
  spectrum: Float32Array
  onset: boolean
  /** Monotonic id of the latest onset event; each consumer tracks the last id
   *  it handled so one event can never be consumed twice. */
  onsetId: number
  /** Envelope that spikes to 1 on onset then decays; drives punch animations. */
  onsetEnv: number
  time: number
}

export const audioFrame: AudioFrame = {
  rms: 0,
  bands: new Array<number>(BAND_COUNT).fill(0),
  spectrum: new Float32Array(SPECTRUM_BINS),
  onset: false,
  onsetId: 0,
  onsetEnv: 0,
  time: 0,
}

/** Apply exponential decay used when no fresh analysis data is available. */
export function decayFrame(f: AudioFrame, factor: number): void {
  const b = f.bands
  for (let i = 0; i < b.length; i++) b[i] *= factor
  const sp = f.spectrum
  for (let i = 0; i < sp.length; i++) sp[i] *= factor
  f.rms *= factor
  f.onsetEnv *= factor
  f.onset = false
}
