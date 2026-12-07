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
  slowWindows: number
  fastWindows: number
  /** Timestamp of the last budget change (ms). */
  lastChange: number
  /** Up-shift cooldown; doubles every time an up-shift is followed by a drop. */
  upCooldownMs: number
  lastWasUp: boolean
}

export function createAutoController(nowMs: number, budget = AUTO_START_BUDGET): AutoController {
  return {
    budget,
    windowStart: nowMs,
    frames: 0,
    sumMs: 0,
    slowWindows: 0,
    fastWindows: 0,
    lastChange: nowMs,
    upCooldownMs: 6000,
    lastWasUp: false,
  }
}

const SLOW_MS = 1000 / 52 // sustained < 52 fps → shed pixels
const FAST_MS = 1000 / 58.5 // sustained ~60 fps → try more pixels
const DOWN_FACTOR = 0.72
const UP_FACTOR = 1.3

/**
 * Feed one frame interval. Returns the new budget when it changes, else null.
 * Hitches (tab refocus, GC, buffer reallocation after a change) are ignored so
 * a single stall can never trigger a down-shift.
 */
export function autoStep(c: AutoController, frameMs: number, nowMs: number, maxBudget = AUTO_MAX_BUDGET): number | null {
  if (frameMs > 0 && frameMs < 200 && nowMs - c.lastChange > 1200) {
    c.frames++
    c.sumMs += frameMs
  }
  if (nowMs - c.windowStart < 1000) return null
  // A handful of samples is enough: the slowest machines are exactly the
  // ones that deliver few frames per window.
  const avg = c.frames >= 4 ? c.sumMs / c.frames : null
  c.windowStart = nowMs
  c.frames = 0
  c.sumMs = 0
  if (avg === null) return null

  if (avg > SLOW_MS) {
    c.slowWindows++
    c.fastWindows = 0
  } else if (avg < FAST_MS) {
    c.fastWindows++
    c.slowWindows = 0
  } else {
    c.slowWindows = 0
    c.fastWindows = 0
  }

  // The budget may sit above what the display can use (small window): shed
  // from the EFFECTIVE pixel count, or a down-shift would change nothing.
  const effective = Math.min(c.budget, Math.max(AUTO_MIN_BUDGET, maxBudget))
  if (c.slowWindows >= 2 && effective > AUTO_MIN_BUDGET) {
    if (c.lastWasUp) c.upCooldownMs = Math.min(120000, c.upCooldownMs * 2)
    c.budget = Math.max(AUTO_MIN_BUDGET, effective * DOWN_FACTOR)
    c.slowWindows = 0
    c.lastChange = nowMs
    c.lastWasUp = false
    return c.budget
  }
  const cap = Math.min(AUTO_MAX_BUDGET, maxBudget)
  if (c.fastWindows >= 4 && c.budget < cap && nowMs - c.lastChange > c.upCooldownMs) {
    c.budget = Math.min(cap, c.budget * UP_FACTOR)
    c.fastWindows = 0
    c.lastChange = nowMs
    c.lastWasUp = true
    return c.budget
  }
  return null
}
