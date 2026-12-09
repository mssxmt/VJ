// Transport: beat/bar timekeeping for quantized scene actions. One instance
// per app, created with an injectable clock for deterministic tests.
// - Internal clock: performance-now based, 40..240 BPM, tap-tempo (median of
//   recent intervals) re-aligns the beat phase.
// - External MIDI clock: 24 PPQN; Start/Continue/Stop and Song Position
//   Pointer. Sync loss latches until an explicit Start/SPP or a manual
//   source switch — a returning clock alone never guesses phase.
import { createRng } from '../lib/random'

export type ClockSource = 'internal' | 'midi'
export type SyncStatus = 'internal' | 'running' | 'stopped' | 'lost'
export type Quantize = 'off' | 'beat' | 'bar' | 'fourBars'

export const MIN_BPM = 40
export const MAX_BPM = 240
const PPQN = 24
/** Tap intervals older than this are dropped (a long pause is not a tempo). */
const TAP_WINDOW = 2
const MAX_TAP_INTERVAL = 2

export interface TransportStatus {
  bpm: number
  running: boolean
  source: ClockSource
  syncStatus: SyncStatus
  /** Continuous beat position since Start (monotonic while running). */
  beatPosition: number
}

/** Median-based tap tempo over the last kept intervals. Exported for tests. */
export function tapBpm(intervals: number[]): number {
  if (intervals.length === 0) return 120
  const sorted = [...intervals].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  const bpm = 60 / median
  return Math.min(MAX_BPM, Math.max(MIN_BPM, bpm))
}

/** Next boundary at or after `from` (exclusive when equal-but-already-fired). */
export function nextBoundary(from: number, quantize: Quantize, beatsPerBar: number): number | null {
  if (quantize === 'off') return from
  const step = quantize === 'beat' ? 1 : quantize === 'bar' ? beatsPerBar : beatsPerBar * 4
  return (Math.floor(from / step) + 1) * step
}

export interface Reservation {
  id: number
  target: number
  quantize: Quantize
  execute: () => void
}

export interface TransportHooks {
  /** Called once when a reservation's boundary is crossed. */
  onFire?: (reservation: Reservation) => void
  onSyncChange?: (status: SyncStatus) => void
}

export interface Transport {
  status(): TransportStatus
  /** Advance internal time; call once per frame. Detects MIDI sync loss. */
  update(): void
  tap(): void
  start(): void
  stop(): void
  setBpm(bpm: number): void
  setSource(source: ClockSource): void
  /** MIDI realtime ingestion (already parsed). Song position in 16th notes. */
  midiClock(): void
  midiStart(): void
  midiContinue(): void
  midiStop(): void
  midiSongPosition(sixteenths: number): void
  /** Register a quantized action; fires once at the boundary via update(). */
  reserve(quantize: Quantize, execute: () => void): Reservation | null
  /** Immediate boundary for a command arriving now (consumed boundaries skip). */
  boundaryFor(quantize: Quantize): number | null
  cancel(reservation: Reservation): void
  pendingCount(): number
}

export function createTransport(
  now: () => number = () => performance.now() / 1000,
  hooks: TransportHooks = {},
  beatsPerBar = 4,
): Transport {
  let bpm = 120
  let running = false
  let source: ClockSource = 'internal'
  let syncStatus: SyncStatus = 'internal'
  let beatPosition = 0
  let lastUpdate = now()
  let lastFiredBoundary = -Infinity
  let reservationSeq = 0
  const reservations: Reservation[] = []
  // MIDI clock tracking
  let lastPulse = -Infinity
  let pulseInterval = 0
  let pulseCount = 0
  let lostLatch = false
  // Tap tracking
  const tapTimes: number[] = []
  const tapScratch: number[] = []

  const setSync = (next: SyncStatus) => {
    if (syncStatus !== next) {
      syncStatus = next
      hooks.onSyncChange?.(next)
    }
  }

  const clearReservations = () => {
    reservations.length = 0
  }

  return {
    status: () => ({ bpm, running, source, syncStatus, beatPosition }),
    update() {
      const t = now()
      const dt = Math.max(0, t - lastUpdate)
      lastUpdate = t
      if (source === 'midi') {
        // MIDI: position advances under the measured pulse rate; the transport
        // halts (and latches loss) when pulses stop arriving.
        const timeout = Math.max(0.5, pulseInterval > 0 ? pulseInterval * 4 : 0.5)
        if (running && lastPulse > -Infinity && t - lastPulse > timeout) {
          running = false
          lostLatch = true
          setSync('lost')
          return
        }
      }
      if (running) beatPosition += (dt * bpm) / 60
      // Fire every reservation whose boundary has been crossed, exactly once.
      for (let i = reservations.length - 1; i >= 0; i--) {
        const r = reservations[i]
        if (beatPosition >= r.target) {
          reservations.splice(i, 1)
          lastFiredBoundary = r.target
          hooks.onFire?.(r)
          r.execute()
        }
      }
    },
    tap() {
      const t = now()
      if (tapTimes.length && t - tapTimes[tapTimes.length - 1] > MAX_TAP_INTERVAL) tapTimes.length = 0
      tapTimes.push(t)
      while (tapTimes.length > 2 && t - tapTimes[0] > TAP_WINDOW) tapTimes.shift()
      if (tapTimes.length < 2) {
        // First tap aligns the phase; tempo comes from the following taps.
        if (source !== 'internal') return
        running = true
        beatPosition = 0
        lastFiredBoundary = -Infinity
        setSync('internal')
        return
      }
      tapScratch.length = 0
      for (let i = 1; i < tapTimes.length; i++) tapScratch.push(tapTimes[i] - tapTimes[i - 1])
      bpm = tapBpm(tapScratch)
      if (source !== 'internal') return
      running = true
      // Re-anchor the phase to the last tap so the next beat lands on it.
      beatPosition = ((t - tapTimes[tapTimes.length - 1]) * bpm) / 60
      setSync('internal')
    },

    start() {
      beatPosition = 0
      lastFiredBoundary = -Infinity
      running = true
      lostLatch = false
      clearReservations()
      setSync(source === 'midi' ? 'running' : 'internal')
    },

    stop() {
      // Stop holds the beat position (MIDI semantics); reservations wait.
      running = false
      setSync(source === 'midi' ? 'stopped' : 'internal')
    },

    setBpm(next) {
      bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, next))
    },

    setSource(next) {
      if (next === source) return
      source = next
      lostLatch = false
      running = false
      lastPulse = -Infinity
      pulseInterval = 0
      pulseCount = 0
      tapTimes.length = 0
      clearReservations()
      setSync('internal')
    },

    midiClock() {
      const t = now()
      if (lastPulse > -Infinity) {
        const interval = t - lastPulse
        if (interval > 0 && interval < 1) {
          // Exponential smoothing of the pulse interval → BPM (24 per quarter).
          pulseInterval = pulseInterval === 0 ? interval : pulseInterval * 0.8 + interval * 0.2
          bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, 60 / (pulseInterval * PPQN)))
        }
      }
      lastPulse = t
      pulseCount++
      if (lostLatch) return // clocks alone do not clear a loss; Start/SPP does
      // Clocks never change running state themselves (MIDI semantics): a
      // clock stream without Start just feeds tempo; pulses confirm liveness.
    },

    midiStart() {
      lostLatch = false
      beatPosition = 0
      lastFiredBoundary = -Infinity
      pulseCount = 0
      clearReservations()
      running = true
      setSync('running')
    },

    midiContinue() {
      if (lostLatch) return // continue without position is ambiguous after loss
      running = true
      setSync('running')
    },

    midiStop() {
      running = false
      setSync('stopped')
    },

    midiSongPosition(sixteenths) {
      lostLatch = false
      beatPosition = sixteenths / 4
      lastFiredBoundary = -Infinity
      clearReservations()
    },

    boundaryFor(quantize) {
      const target = nextBoundary(beatPosition, quantize, beatsPerBar)
      if (target === null) return beatPosition
      // Arriving exactly on an already-consumed boundary takes the next one.
      if (target <= lastFiredBoundary) {
        return nextBoundary(beatPosition + 1e-9, quantize, beatsPerBar) ?? target
      }
      return target
    },

    reserve(quantize, execute) {
      if (quantize === 'off') return null // immediate commands don't reserve
      const target = this.boundaryFor(quantize)
      if (target === null) return null
      const reservation: Reservation = { id: ++reservationSeq, target, quantize, execute }
      reservations.push(reservation)
      return reservation
    },

    cancel(reservation) {
      const index = reservations.indexOf(reservation)
      if (index >= 0) reservations.splice(index, 1)
    },

    pendingCount: () => reservations.length,
  }
}

/** App-wide transport singleton (browser clock). Tests create their own. */
export const transport = createTransport()

/** Deterministic manual clock for tests. */
export function createManualClock(start = 0): { now: () => number; advance: (seconds: number) => void } {
  let t = start
  return {
    now: () => t,
    advance: (seconds) => {
      t += seconds
    },
  }
}

// Re-export so transport consumers don't import random directly (keeps the
// rng dependency swappable if the stream derivation ever changes).
export const transportRng = createRng
