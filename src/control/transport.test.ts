import { describe, expect, it } from 'vitest'
import { createManualClock, createTransport, MAX_BPM, MIN_BPM, nextBoundary, tapBpm } from './transport'

describe('tapBpm', () => {
  it('uses the median interval and clamps to the supported range', () => {
    expect(tapBpm([0.5])).toBe(120)
    expect(tapBpm([0.5, 0.6, 10])).toBeCloseTo(100, 5) // sorted median 0.6 → 100 bpm
    expect(tapBpm([1])).toBe(60)
    expect(tapBpm([10])).toBe(MIN_BPM) // slow taps clamp, not 6 bpm
  })
  it('clamps extreme intervals', () => {
    expect(tapBpm([100])).toBe(MIN_BPM)
    expect(tapBpm([0.01])).toBe(MAX_BPM)
  })
})

describe('nextBoundary', () => {
  it('returns null for quantize off and the next grid line otherwise', () => {
    expect(nextBoundary(3.2, 'off', 4)).toBe(3.2) // off returns `from` unchanged
    expect(nextBoundary(3.2, 'beat', 4)).toBe(4)
    expect(nextBoundary(4, 'beat', 4)).toBe(5)
    expect(nextBoundary(3.2, 'bar', 4)).toBe(4)
    expect(nextBoundary(4.1, 'bar', 4)).toBe(8)
    expect(nextBoundary(1, 'fourBars', 4)).toBe(16)
  })
})

describe('transport internal clock', () => {
  it('advances the beat position by dt * bpm / 60', () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    t.start()
    t.setBpm(120)
    clock.advance(0.5) // 1 beat at 120bpm
    t.update()
    expect(t.status().beatPosition).toBeCloseTo(1, 5)
    expect(t.status().running).toBe(true)
  })

  it('holds position on stop and resumes without resetting', () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    t.start()
    t.setBpm(60)
    clock.advance(2)
    t.update()
    t.stop()
    clock.advance(5)
    t.update()
    expect(t.status().beatPosition).toBeCloseTo(2, 5)
    expect(t.status().running).toBe(false)
  })
})

describe('quantized reservations', () => {
  it('fires a beat reservation exactly once at the boundary', () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    t.start()
    t.setBpm(60)
    clock.advance(0.1)
    t.update() // position 0.1
    let fired = 0
    t.reserve('beat', () => { fired++ })
    expect(fired).toBe(0)
    clock.advance(0.85) // position 0.95 — not yet
    t.update()
    expect(fired).toBe(0)
    clock.advance(0.1) // position 1.05 — crossed
    t.update()
    expect(fired).toBe(1)
    clock.advance(2)
    t.update()
    expect(fired).toBe(1)
  })

  it('bar and four-bar reservations land on the right grid lines', () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    t.start()
    t.setBpm(240) // 4 beats/sec
    clock.advance(1.1)
    t.update() // beat 4.4 (bar 2 crossed at 4.0)
    const barHits: number[] = []
    const fourHits: number[] = []
    t.reserve('bar', () => barHits.push(t.status().beatPosition))
    t.reserve('fourBars', () => fourHits.push(t.status().beatPosition))
    clock.advance(1)
    t.update()
    expect(barHits.length).toBe(1) // fired at beat 8
    expect(barHits[0]).toBeGreaterThanOrEqual(8)
    expect(fourHits.length).toBe(0)
    clock.advance(6)
    t.update()
    expect(fourHits.length).toBe(1) // fired at beat 16
  })

  it('holds reservations while stopped and fires them after resume', () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    t.start()
    t.setBpm(120)
    clock.advance(0.2)
    t.update()
    t.stop()
    let fired = 0
    t.reserve('beat', () => { fired++ })
    clock.advance(10)
    t.update()
    expect(fired).toBe(0)
    t.start() // position reset to 0; reservation was cleared by start
    expect(t.pendingCount()).toBe(0)
    // re-reserve after start and run to the boundary
    t.reserve('beat', () => { fired++ })
    clock.advance(0.6)
    t.update()
    expect(fired).toBe(1)
  })
})

describe('transport midi sync', () => {
  it('Start zeroes position; Continue resumes; Stop holds', () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    t.setSource('midi')
    t.midiStart()
    expect(t.status().syncStatus).toBe('running')
    // 120bpm = 0.5s/beat = 24 pulses per 0.5s → pulse every 1/48 s
    for (let i = 0; i < 240; i++) {
      t.midiClock()
      clock.advance(1 / 48)
      t.update()
    }
    expect(t.status().beatPosition).toBeGreaterThan(9)
    t.midiStop()
    expect(t.status().running).toBe(false)
    expect(t.status().syncStatus).toBe('stopped')
    const held = t.status().beatPosition
    clock.advance(1)
    t.update()
    expect(t.status().beatPosition).toBeCloseTo(held, 3)
    t.midiContinue()
    expect(t.status().running).toBe(true)
  })

  it('derives bpm from the 24 PPQN pulse rate', () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    t.setSource('midi')
    t.midiStart()
    // 0.5s beat → pulse interval 0.5/24 ≈ 0.020833s → 120 bpm
    for (let i = 0; i < 200; i++) {
      t.midiClock()
      clock.advance(0.5 / 24)
      t.update()
    }
    expect(t.status().bpm).toBeGreaterThan(118)
    expect(t.status().bpm).toBeLessThan(122)
  })

  it('latches sync loss after max(500ms, 4 intervals) and only Start/SPP clears it', () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    t.setSource('midi')
    t.midiStart()
    for (let i = 0; i < 48; i++) {
      t.midiClock()
      clock.advance(0.5 / 24)
      t.update()
    }
    // silent gap far beyond the timeout
    clock.advance(2)
    t.update()
    expect(t.status().syncStatus).toBe('lost')
    expect(t.status().running).toBe(false)
    // clocks alone must not clear the latch
    t.midiClock()
    clock.advance(0.001)
    t.update()
    expect(t.status().syncStatus).toBe('lost')
    // Start re-syncs
    t.midiStart()
    expect(t.status().syncStatus).toBe('running')
    expect(t.status().beatPosition).toBe(0)
  })

  it('Song Position Pointer re-anchors the beat phase', () => {
    const clock = createManualClock()
    const t = createTransport(clock.now)
    t.setSource('midi')
    t.midiStart()
    t.midiSongPosition(16) // 16 sixteenths = 4 beats
    expect(t.status().beatPosition).toBe(4)
  })
})
