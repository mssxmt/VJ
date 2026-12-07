// Render-resolution policy. The canvas renders at a PIXEL BUDGET instead of
// raw devicePixelRatio: a 4K/5K panel at DPR 2 asks for 8-15 MP per buffer,
// and every deck owns several HalfFloat buffers — the old app simply ran out
// of GPU memory there. The browser upscales the canvas via CSS, which costs
// nothing and looks identical to an in-GL upscale. Pure module: no DOM/three.

export type QualityTier = 'auto' | 'low' | 'medium' | 'high' | 'ultra'

export const QUALITY_TIERS: readonly QualityTier[] = ['auto', 'low', 'medium', 'high', 'ultra']

export const QUALITY_LABEL: Record<QualityTier, string> = {
  auto: 'Auto',
  low: '720p',
  medium: '1080p',
  high: '1440p',
  ultra: '4K',
}

/** Pixel budgets per fixed tier (width x height of the 16:9 reference). */
export const TIER_BUDGET: Record<Exclude<QualityTier, 'auto'>, number> = {
  low: 1280 * 720,
  medium: 1920 * 1080,
  high: 2560 * 1440,
  ultra: 3840 * 2160,
}

/** Auto never drops below this — under ~0.5 MP the HUD hairlines fall apart. */
export const AUTO_MIN_BUDGET = 960 * 540
export const AUTO_MAX_BUDGET = TIER_BUDGET.ultra
/** Auto starts here: a clean 1080p-class image, then earns its way up. */
export const AUTO_START_BUDGET = TIER_BUDGET.medium

/** Device-pixel-ratio that renders a cssW x cssH canvas within `budget`
 *  pixels, never above the display's native ratio. Quantized to 1/32 so
 *  sub-pixel window drags don't reallocate every buffer on every event. */
export function budgetDpr(cssW: number, cssH: number, deviceDpr: number, budget: number): number {
  const area = Math.max(1, cssW * cssH)
  const native = Math.max(0.25, deviceDpr)
  const fit = Math.sqrt(Math.max(1, budget) / area)
  const dpr = Math.min(native, fit)
  return Math.max(0.25, Math.floor(dpr * 32) / 32)
}

/** MSAA samples for the deck render buffer at a given pixel count. Wire
 *  edges alias badly without MSAA, but 4x at 4K costs ~400 MB per deck —
 *  the budget decides. */
export function msaaSamples(pixels: number): number {
  if (pixels <= 2.3e6) return 4
  if (pixels <= 4.2e6) return 2
  return 0
}

// --- Auto controller ---------------------------------------------------------

export interface AutoController {
  budget: number
  /** Accumulating 1 s measurement window. */
  windowStart: number
  frames: number
  sumMs: number
  /** This window's frame intervals (for the low percentile). */
  intervals: Float32Array
  /** Low-percentile interval of recent windows — the display's frame period
   *  shows through as the fastest frames the loop ever gets. */
  floors: number[]
  slowWindows: number
  fastWindows: number
  /** Timestamp of the last budget change (ms). */
  lastChange: number
  /** Up-shift cooldown; doubles every time an up-shift is followed by a drop. */
  upCooldownMs: number
  lastWasUp: boolean
  /** Budget before the last up-shift — known to hold the frame rate. */
  lastGood: number
  /** Up-shifts stay at or below this until ceilingUntil (set when an
   *  up-shift failed). */
  ceiling: number
  ceilingUntil: number
  /** Display period (ms) whose sub-60 reading has been probed already. */
  probedPeriod: number
}

export function createAutoController(nowMs: number, budget = AUTO_START_BUDGET): AutoController {
  return {
    budget,
    windowStart: nowMs,
    frames: 0,
    sumMs: 0,
    intervals: new Float32Array(MAX_WINDOW_FRAMES),
    floors: [],
    slowWindows: 0,
    fastWindows: 0,
    lastChange: nowMs,
    upCooldownMs: 6000,
    lastWasUp: false,
    lastGood: budget,
    ceiling: Infinity,
    ceilingUntil: 0,
    probedPeriod: 0,
  }
}

const MAX_WINDOW_FRAMES = 512
const FLOOR_WINDOWS = 8
const PERIOD_60 = 1000 / 60
/** Refresh periods a display actually runs at below 60 Hz (50 Hz PAL
 *  projectors, 4K over HDMI 1.4 at 30/25/24 Hz, 48 Hz cinema modes). */
const SUB_60_PERIODS = [1000 / 50, 1000 / 48, 1000 / 30, 1000 / 25, 1000 / 24]
const SLOW_RATIO = 1.12 // 60 Hz: < ~53.5 fps sustained → shed pixels
const FAST_RATIO = 1.04 // 60 Hz: > ~57.7 fps sustained → try more pixels
const DOWN_FACTOR = 0.72
const UP_FACTOR = 1.3
const CEILING_MS = 5 * 60 * 1000

/** The frame period Auto should hold. Faster displays still target 60 fps
 *  (a 120 Hz panel must not cost half the resolution); a display that can
 *  only show 50 or 30 fps is judged against its own period — measured
 *  against 60 fps it read as permanently slow and shed to the floor. A
 *  steady interval that is no real refresh rate is a slow GPU. */
export function targetPeriod(floorMs: number): number {
  if (!(floorMs > PERIOD_60 * FAST_RATIO)) return PERIOD_60
  return SUB_60_PERIODS.find((p) => Math.abs(floorMs - p) <= p * 0.04) ?? PERIOD_60
}

function lowPercentile(values: Float32Array, n: number): number {
  const sorted = values.slice(0, n).sort()
  return sorted[Math.floor(n * 0.1)]
}

/**
 * Feed one frame interval. Returns the new budget when it changes, else null.
 * Hitches (tab refocus, GC, buffer reallocation after a change) are ignored so
 * a single stall can never trigger a down-shift.
 */
export function autoStep(c: AutoController, frameMs: number, nowMs: number, maxBudget = AUTO_MAX_BUDGET): number | null {
  if (frameMs > 0 && frameMs < 200 && nowMs - c.lastChange > 1200 && c.frames < MAX_WINDOW_FRAMES) {
    c.intervals[c.frames] = frameMs
    c.frames++
    c.sumMs += frameMs
  }
  if (nowMs - c.windowStart < 1000) return null
  // A handful of samples is enough: the slowest machines are exactly the
  // ones that deliver few frames per window.
  const avg = c.frames >= 4 ? c.sumMs / c.frames : null
  if (avg !== null) {
    c.floors.push(lowPercentile(c.intervals, c.frames))
    if (c.floors.length > FLOOR_WINDOWS) c.floors.shift()
  }
  c.windowStart = nowMs
  c.frames = 0
  c.sumMs = 0
  if (avg === null) return null

  const period = targetPeriod(Math.min(...c.floors))
  if (avg > period * SLOW_RATIO) {
    c.slowWindows++
    c.fastWindows = 0
  } else if (avg < period * FAST_RATIO) {
    c.fastWindows++
    c.slowWindows = 0
  } else {
    c.slowWindows = 0
    c.fastWindows = 0
  }

  // The budget may sit above what the display can use (small window): shed
  // from the EFFECTIVE pixel count, or a down-shift would change nothing.
  const effective = Math.min(c.budget, Math.max(AUTO_MIN_BUDGET, maxBudget))
  // A GPU pacing at exactly every other 60 Hz vsync looks like a 30 Hz
  // display. One probe step tells them apart: if frames then come faster,
  // the recent floor drops back to 60 Hz and the normal rules take over.
  const probe = period > PERIOD_60 && c.probedPeriod !== period && c.floors.length >= 2
  if (period === PERIOD_60) c.probedPeriod = 0
  if ((c.slowWindows >= 2 || probe) && effective > AUTO_MIN_BUDGET) {
    const failedUp = !probe && c.lastWasUp
    if (probe) c.probedPeriod = period
    if (failedUp) {
      c.upCooldownMs = Math.min(120000, c.upCooldownMs * 2)
      // Remember the failure: re-testing it every two minutes forever was a
      // visible stutter (two buffer reallocations + seconds below target).
      // Return to the budget that held, and stay there for a while.
      // (A window that shrank since may leave lastGood above what renders.)
      c.ceiling = c.lastGood < effective ? c.lastGood : effective * DOWN_FACTOR
      c.ceilingUntil = nowMs + CEILING_MS
    }
    c.budget = Math.max(AUTO_MIN_BUDGET, failedUp ? c.ceiling : effective * DOWN_FACTOR)
    c.slowWindows = 0
    c.fastWindows = 0
    c.lastChange = nowMs
    c.lastWasUp = false
    return c.budget
  }
  let cap = Math.min(AUTO_MAX_BUDGET, maxBudget)
  if (nowMs < c.ceilingUntil) cap = Math.min(cap, c.ceiling)
  if (c.fastWindows >= 4 && c.budget < cap && nowMs - c.lastChange > c.upCooldownMs) {
    c.lastGood = c.budget
    c.budget = Math.min(cap, c.budget * UP_FACTOR)
    c.fastWindows = 0
    c.lastChange = nowMs
    c.lastWasUp = true
    return c.budget
  }
  return null
}
