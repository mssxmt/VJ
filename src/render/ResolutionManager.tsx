// Decides the canvas DPR from the quality tier, the canvas CSS size and the
// display's native ratio (re-evaluated when the window moves to a monitor
// with a different DPR). In Auto it measures real frame intervals and trades
// pixels for frame rate — a VJ output must hold its frame rate first.
import { useEffect, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  AUTO_START_BUDGET,
  TIER_BUDGET,
  autoStep,
  budgetDpr,
  createAutoController,
} from './quality'
import { useQualityStore } from './qualityStore'
import { recorder } from '../recorder'

/** Re-render trigger for DPR changes that come without a resize (window
 *  dragged to a monitor with another scale factor). The value itself is
 *  re-read from window.devicePixelRatio at use sites: some DPR changes
 *  (emulation, zoom) only surface on the next resize. */
function useDeviceDpr(): number {
  const [dpr, setDpr] = useState(() => window.devicePixelRatio || 1)
  useEffect(() => {
    let query: MediaQueryList | null = null
    const onChange = () => {
      setDpr(window.devicePixelRatio || 1)
      subscribe()
    }
    // A resolution media query only fires when leaving ITS ratio, so it is
    // re-armed for the new ratio after every change.
    const subscribe = () => {
      query?.removeEventListener('change', onChange)
      query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      query.addEventListener('change', onChange)
    }
    subscribe()
    return () => query?.removeEventListener('change', onChange)
  }, [])
  return dpr
}

export function ResolutionManager() {
  const size = useThree((s) => s.size)
  const tier = useQualityStore((s) => s.tier)
  const watchedDpr = useDeviceDpr()
  const deviceDpr = window.devicePixelRatio || watchedDpr
  const [autoBudget, setAutoBudget] = useState(AUTO_START_BUDGET)
  const controller = useRef(createAutoController(performance.now()))
  const nativePx = Math.max(1, size.width * size.height * deviceDpr * deviceDpr)
  const nativeRef = useRef(nativePx)
  nativeRef.current = nativePx

  const budget = tier === 'auto' ? autoBudget : TIER_BUDGET[tier]

  useEffect(() => {
    const dpr = budgetDpr(size.width, size.height, deviceDpr, budget)
    if (useQualityStore.getState().dpr !== dpr) useQualityStore.setState({ dpr })
  }, [size.width, size.height, deviceDpr, budget])

  useEffect(() => {
    if (tier !== 'auto') return
    controller.current = createAutoController(performance.now())
    setAutoBudget(controller.current.budget)
  }, [tier])

  const last = useRef(performance.now())
  const fps = useRef({ frames: 0, start: performance.now() })
  useFrame(() => {
    const now = performance.now()
    const ms = now - last.current
    last.current = now
    if (document.visibilityState !== 'visible') return

    const f = fps.current
    f.frames++
    if (now - f.start >= 500) {
      useQualityStore.setState({ fps: Math.round((f.frames * 1000) / (now - f.start)) })
      f.frames = 0
      f.start = now
    }

    // A resolution change mid-recording would change the encoded stream's
    // frame size — hold the current budget while REC runs.
    if (tier !== 'auto' || recorder.recording) return
    const next = autoStep(controller.current, ms, now, nativeRef.current)
    if (next !== null) setAutoBudget(next)
  }, -3)

  return null
}
