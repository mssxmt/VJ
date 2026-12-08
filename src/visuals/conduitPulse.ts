// Light pulses travelling a conduit route. Kept out of Conduits.tsx so the
// travel rule is unit-tested: a pulse's progress is integrated per frame,
// never derived from launch time × the current rate (lowering Flow then
// pulled finished pulses back onto their routes).

export interface Pulse {
  pipe: number
  /** Distance travelled along the pipe; NaN = free slot. */
  s: number
  /** Seconds before it starts moving (the launch ripple across runs). */
  wait: number
  level: number
}

export function freePulse(pipe: number): Pulse {
  return { pipe, s: Number.NaN, wait: 0, level: 0 }
}

export function isFree(p: Pulse): boolean {
  return Number.isNaN(p.s)
}

export function launchPulse(p: Pulse, wait: number, level: number): void {
  p.s = 0
  p.wait = wait
  p.level = level
}

/** Advance one frame; returns whether the pulse is on its route and moving. */
export function advancePulse(p: Pulse, dt: number, rate: number, length: number): boolean {
  if (isFree(p)) return false
  if (p.wait > 0) {
    p.wait -= dt
    return false
  }
  p.s += rate * dt
  if (p.s > length) {
    p.s = Number.NaN
    return false
  }
  return true
}
