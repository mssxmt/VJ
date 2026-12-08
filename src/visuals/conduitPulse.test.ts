import { describe, expect, it } from 'vitest'
import { advancePulse, freePulse, isFree, launchPulse } from './conduitPulse'

describe('conduit pulse travel', () => {
  it('waits out its ripple delay, then travels rate × dt per frame', () => {
    const p = freePulse(0)
    launchPulse(p, 0.1, 1)
    expect(advancePulse(p, 0.05, 4, 10)).toBe(false)
    expect(advancePulse(p, 0.05, 4, 10)).toBe(false)
    expect(advancePulse(p, 0.05, 4, 10)).toBe(true)
    expect(p.s).toBeCloseTo(0.2, 9)
  })

  it('frees its slot once past the end of its route, and stays free', () => {
    const p = freePulse(0)
    launchPulse(p, 0, 1)
    expect(advancePulse(p, 1, 4, 3)).toBe(false)
    expect(isFree(p)).toBe(true)
    expect(advancePulse(p, 1, 4, 3)).toBe(false)
    expect(isFree(p)).toBe(true)
  })

  it('never moves backward or revives when the flow rate drops mid-flight', () => {
    const p = freePulse(0)
    launchPulse(p, 0, 1)
    let last = 0
    for (const rate of [5.4, 5.4, 1.4, 1.4, 5.4]) {
      advancePulse(p, 0.5, rate, 20)
      expect(p.s).toBeGreaterThan(last)
      last = p.s
    }
    const done = freePulse(0)
    launchPulse(done, 0, 1)
    advancePulse(done, 5, 5.4, 20)
    expect(isFree(done)).toBe(true)
    // Flow drops to its minimum after the pulse finished: still nothing on the route.
    expect(advancePulse(done, 0.016, 1.4, 20)).toBe(false)
    expect(isFree(done)).toBe(true)
  })

  it('leaves a free slot free', () => {
    const p = freePulse(3)
    expect(advancePulse(p, 0.5, 4, 10)).toBe(false)
    expect(isFree(p)).toBe(true)
  })
})
