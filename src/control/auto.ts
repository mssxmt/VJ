// Automation, split into three independent assists (plan section 9):
// - Motion Assist: LFO + audio-band modulation on continuous params (the
//   former single AUTO). Sub-routes map the old machine/effects/camera
//   toggles; the 16-onset seed regen is GONE (Variation Assist owns
//   structural change now — no double automation).
// - Variation Assist: on explicit enable, generates a locked-respecting
//   variation of the playing scene every N bars and lands it through the
//   performance machine as a crossfade. Skips while a take is in flight.
// - Auto Director: advances through the project's scenes every dwellBars,
//   paused by any manual launch until explicitly resumed.
import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { lfoValue } from './lfo'
import { modulation, effectiveValue, useParamStore } from './store'
import { audioFrame } from '../audio/frame'
import { getParam } from './params'
import { transport } from './transport'
import { randomizeScene } from '../scenes/randomize'
import { useSceneStore, currentProject } from '../scenes/store'
import { usePerformanceStore } from '../performance/store'
import { useDirectorStore } from '../performance/director'

const BEATS_PER_BAR = 4

export function AutoPilot() {
  const lastVarBar = useRef(-1)
  const lastDirBeat = useRef(0)

  useFrame((state) => {
    const t = state.clock.elapsedTime
    // This component is the sole writer to the modulation map, so clear it
    // every frame and re-set only the active sub-modes.
    modulation.clear()
    const motion = effectiveValue('auto.master') > 0.5

    // --- Motion Assist ----------------------------------------------------
    if (motion && effectiveValue('auto.effects') > 0.5) {
      modulation.set('effects.glitch', lfoValue('sine', t, 0.05) * 0.3 + audioFrame.onsetEnv * 0.3)
      modulation.set('effects.chroma', lfoValue('sine', t, 0.07, 0.3) * 0.2)
      const bloomDef = getParam('effects.bloom')
      modulation.set('effects.bloom', lfoValue('sine', t, 0.03) * 0.3 * (bloomDef.max - bloomDef.min) * 0.2)
      modulation.set('effects.stretchV', audioFrame.onsetEnv * Math.max(0, lfoValue('square', t, 0.5)) * 0.9)
      modulation.set('effects.stretchH', audioFrame.onsetEnv * Math.max(0, lfoValue('square', t, 0.5, 0.5)) * 0.9)
    }
    if (motion && effectiveValue('auto.camera') > 0.5) {
      modulation.set('machine.spinX', lfoValue('sine', t, 0.07) * 0.5)
      modulation.set('machine.spinY', lfoValue('sine', t, 0.05, 0.25) * 0.6)
      modulation.set('machine.spinZ', lfoValue('sine', t, 0.09, 0.6) * 0.3)
    }

    // --- Variation Assist -------------------------------------------------
    if (effectiveValue('auto.variation') > 0.5) {
      const status = transport.status()
      if (status.running) {
        const bar = Math.floor(status.beatPosition / BEATS_PER_BAR)
        const interval = Math.max(1, Math.round(effectiveValue('auto.variationBars')))
        if (bar >= interval && bar % interval === 0 && lastVarBar.current !== bar) {
          lastVarBar.current = bar
          tryVariation(t)
        }
      }
    }

    // --- Auto Director ----------------------------------------------------
    if (effectiveValue('auto.director') > 0.5 && !useDirectorStore.getState().paused) {
      const status = transport.status()
      if (status.running) {
        const dwellBeats = Math.max(1, Math.round(effectiveValue('auto.directorBars'))) * BEATS_PER_BAR
        const beat = Math.floor(status.beatPosition)
        if (lastDirBeat.current === 0) lastDirBeat.current = beat
        else if (beat - lastDirBeat.current >= dwellBeats) {
          lastDirBeat.current = beat
          directAdvance()
        }
      }
    }
  })
  return null
}

/** One structural variation of the playing scene, landed as a crossfade. */
export function tryVariation(t: number): void {
  void t
  const perf = usePerformanceStore.getState()
  if (perf.pending || perf.transition || perf.mix > 0.001) return // both decks hot
  const sceneState = useSceneStore.getState()
  if (sceneState.status !== 'ready' || !sceneState.workspace) return
  const project = currentProject(sceneState.workspace)
  const playing = project.scenes.find((s) => s.id === project.activeSceneId)
  if (!playing) return
  try {
    // From the picture on air, live tweaks included; once a variation itself
    // plays, from the scene as it left. The saved version alone would snap a
    // previewed look back for one bar.
    const base = sceneState.onAirScene(project.id, playing.id) ?? sceneState.resolveTake(playing)
    const varied = randomizeScene({ scene: base, mode: 'variation', seed: Math.floor(Math.random() * 0xffffffff) })
    // Transient document (not saved); the take lands it on the live surface.
    perf.take({ ...varied, id: crypto.randomUUID() }, 'crossfade', 'off', 4)
  } catch {
    // All-locked policy or similar: skip this bar silently.
  }
}

/** Advance to the next scene (ordered, no immediate repeat). */
function directAdvance(): void {
  const perf = usePerformanceStore.getState()
  if (perf.pending || perf.transition) return
  const sceneState = useSceneStore.getState()
  if (sceneState.status !== 'ready' || !sceneState.workspace) return
  const project = currentProject(sceneState.workspace)
  if (project.scenes.length < 2) return
  const index = project.scenes.findIndex((s) => s.id === project.activeSceneId)
  const next = (index + 1) % project.scenes.length
  useDirectorStore.setState({ lastLaunched: project.scenes[next].id })
  perf.take(sceneState.resolveTake(project.scenes[next]), 'crossfade', 'bar', 4)
}

void useParamStore
