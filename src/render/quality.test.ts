import { describe, expect, it } from 'vitest'
import {
  AUTO_MIN_BUDGET,
  AUTO_START_BUDGET,
  TIER_BUDGET,
  autoStep,
  budgetDpr,
  createAutoController,
  msaaSamples,
} from './quality'

describe('budgetDpr', () => {
  it('keeps the native ratio when the canvas already fits the budget', () => {
    expect(budgetDpr(1280, 720, 1, TIER_BUDGET.medium)).toBe(1)
  })

  it('never exceeds the device pixel ratio', () => {
    expect(budgetDpr(800, 450, 2, TIER_BUDGET.ultra)).toBe(2)
  })

  it('scales a 4K DPR-2 panel down to the budget instead of 15 MP', () => {
    // 4K monitor in "looks like 2560x1440" mode = 5120x2880 native pixels.
    const dpr = budgetDpr(2560, 1440, 2, TIER_BUDGET.ultra)
    const pixels = 2560 * dpr * 1440 * dpr
    expect(pixels).toBeLessThanOrEqual(TIER_BUDGET.ultra)
    expect(pixels).toBeGreaterThan(TIER_BUDGET.ultra * 0.9)
  })

  it('renders a fullscreen 4K DPR-1 canvas at 1080p on the medium tier', () => {
    const dpr = budgetDpr(3840, 2160, 1, TIER_BUDGET.medium)
    expect(dpr).toBe(0.5)
  })

  it('quantizes so sub-pixel window drags reuse the same ratio', () => {
    expect(budgetDpr(1920, 1080, 2, TIER_BUDGET.high)).toBe(budgetDpr(1921, 1081, 2, TIER_BUDGET.high))
  })
})

describe('msaaSamples', () => {
  it('uses 4x up to 1080p-class buffers, 2x to 1440p, none at 4K', () => {
    expect(msaaSamples(1920 * 1080)).toBe(4)
    expect(msaaSamples(2560 * 1440)).toBe(2)
    expect(msaaSamples(3840 * 2160)).toBe(0)
  })
})

function feed(c: ReturnType<typeof createAutoController>, frameMs: number, seconds: number, start: number, max?: number) {
  let now = start
  const changes: number[] = []
  const end = start + seconds * 1000
  while (now < end) {
    now += frameMs
    const next = autoStep(c, frameMs, now, max)
    if (next !== null) changes.push(next)
  }
  return { now, changes }
}

describe('auto controller', () => {
  it('sheds pixels after two consecutive slow seconds', () => {
    const c = createAutoController(0)
    const { changes } = feed(c, 25, 4.5, 0)
    expect(changes.length).toBeGreaterThanOrEqual(1)
    expect(changes[0]).toBeLessThan(AUTO_START_BUDGET)
  })

  it('never drops below the floor', () => {
    const c = createAutoController(0)
    feed(c, 60, 60, 0)
    expect(c.budget).toBe(AUTO_MIN_BUDGET)
  })

  it('climbs back when frames are fast, but not above the cap', () => {
    const c = createAutoController(0, AUTO_MIN_BUDGET)
    feed(c, 16.6, 120, 0, TIER_BUDGET.high)
    expect(c.budget).toBe(TIER_BUDGET.high)
  })

  it('ignores hitches (tab refocus, GC) instead of down-shifting', () => {
    const c = createAutoController(0)
    let now = 0
    for (let i = 0; i < 400; i++) {
      const ms = i % 50 === 0 ? 500 : 16.6
      now += ms
      autoStep(c, ms, now)
    }
    expect(c.budget).toBeGreaterThanOrEqual(AUTO_START_BUDGET)
  })

  it('backs off up-shifts after an up-shift was followed by a drop', () => {
    const c = createAutoController(0, AUTO_MIN_BUDGET)
    const up = feed(c, 16.6, 12, 0)
    expect(up.changes.length).toBeGreaterThan(0)
    const before = c.upCooldownMs
    feed(c, 30, 5, up.now)
    expect(c.upCooldownMs).toBeGreaterThan(before)
  })
})

describe('auto controller with a small window', () => {
  it('down-shifts from the pixels actually rendered, not an unused budget', () => {
    const c = createAutoController(0, TIER_BUDGET.ultra)
    // Window only has 1 MP of native pixels; frames are slow.
    feed(c, 30, 4.5, 0, 1_000_000)
    expect(c.budget).toBeLessThan(1_000_000)
  })
})

/** A GPU that holds `fastMs` up to `limit` pixels and `slowMs` above it. */
function feedGpu(c: ReturnType<typeof createAutoController>, limit: number, fastMs: number, slowMs: number, seconds: number, start = 0) {
  let now = start
  let failures = 0
  let wasAbove = c.budget > limit
  const end = start + seconds * 1000
  while (now < end) {
    const ms = c.budget > limit ? slowMs : fastMs
    now += ms
    autoStep(c, ms, now)
    const above = c.budget > limit
    if (above && !wasAbove) failures++
    wasAbove = above
  }
  return { now, failures }
}

describe('auto controller on sub-60 Hz displays', () => {
  it('holds resolution on a 50 Hz projector instead of shedding to the floor', () => {
    const c = createAutoController(0)
    feed(c, 20, 90, 0)
    expect(c.budget).toBeGreaterThanOrEqual(AUTO_START_BUDGET * 0.72)
  })

  it('holds resolution on a 30 Hz 4K link, and still climbs when the GPU has headroom', () => {
    const c = createAutoController(0)
    feed(c, 1000 / 30, 180, 0)
    expect(c.budget).toBeGreaterThanOrEqual(AUTO_START_BUDGET)
  })

  it('still sheds a GPU that renders at exactly every other 60 Hz vsync', () => {
    // Looks like a 30 Hz display until a probe step shows faster frames.
    const c = createAutoController(0)
    feedGpu(c, 1.5e6, 1000 / 60, 1000 / 30, 40)
    expect(c.budget).toBeLessThanOrEqual(1.5e6)
  })

  it('treats a steady non-standard interval as a slow GPU, not a display', () => {
    const c = createAutoController(0)
    feed(c, 25, 30, 0)
    expect(c.budget).toBe(AUTO_MIN_BUDGET)
  })
})

describe('auto controller ceiling', () => {
  it('stops re-testing a budget that already failed (no stutter every two minutes)', () => {
    const c = createAutoController(0, AUTO_MIN_BUDGET)
    const { failures } = feedGpu(c, 1.6e6, 16.6, 25, 600)
    // One failure finds the ceiling; one retry after it expires.
    expect(failures).toBeLessThanOrEqual(2)
    expect(c.budget).toBeGreaterThan(1.6e6 * 0.6)
  })
})
