// Particle swarm — THREE.Points driven by CPU-integrated preallocated state.
// Orbit steers particles into tangential circulation, its complement into a
// slowly rotating per-particle wander; spread is a soft radial bound and each
// audio onset fires one outward impulse. All state lives in typed arrays —
// nothing is allocated per frame.
import { useEffect, useMemo } from 'react'
import { useDeckFrame } from '../render/useDeckFrame'
import * as THREE from 'three'
import { audioFrame } from '../audio/frame'
import { createRng } from '../lib/random'
import { SECONDARY_LAYER_KINDS } from './registry'
import type { LayerVisualProps } from './types'

const DEFAULTS: Record<string, number> = Object.fromEntries(
  SECONDARY_LAYER_KINDS.swarm.params.map((d) => [d.id, d.default]),
)

const ORBIT_SPEED = 1.5 // tangential units/s at speed = 1
const DRIFT_SPEED = 0.8 // wander units/s at speed = 1
const ALIGN_RATE = 2.2 // 1/s steering toward the blended target velocity
const CONTAIN_PULL = 3.5 // soft radial-bound stiffness
const BURST_STRENGTH = 5 // outward kick in units/s at burst = reactivity = 1
const DRIFT_TURN = 0.3 // rad/s rotation of each wander direction

interface SwarmState {
  geometry: THREE.BufferGeometry
  positions: Float32Array
  velocities: Float32Array
  /** Per-particle 0..1 variation seed: speed, burst bias, orbit weight, tilt. */
  variance: Float32Array
  /** Per-particle wander phase (radians). */
  phase: Float32Array
  count: number
}

function createSwarm(seed: number, count: number): SwarmState {
  const rng = createRng(seed)
  const positions = new Float32Array(count * 3)
  const velocities = new Float32Array(count * 3)
  const variance = new Float32Array(count)
  const phase = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const i3 = i * 3
    // Start on a shell inside the default spread; the soft bound reshapes it.
    const theta = rng() * Math.PI * 2
    const cosPhi = rng() * 2 - 1
    const sinPhi = Math.sqrt(1 - cosPhi * cosPhi)
    const r = 2 + rng() * 3
    positions[i3] = r * sinPhi * Math.cos(theta)
    positions[i3 + 1] = r * cosPhi
    positions[i3 + 2] = r * sinPhi * Math.sin(theta)
    variance[i] = rng()
    phase[i] = rng() * Math.PI * 2
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  return { geometry, positions, velocities, variance, phase, count }
}

export function Swarm({ seed, params, palette, reactivity }: LayerVisualProps) {
  const count = Math.min(4000, Math.max(100, Math.round(params.count ?? DEFAULTS.count)))
  const size = params.size ?? DEFAULTS.size
  const spread = params.spread ?? DEFAULTS.spread
  const speed = params.speed ?? DEFAULTS.speed
  const orbit = params.orbit ?? DEFAULTS.orbit
  const burst = params.burst ?? DEFAULTS.burst

  const swarm = useMemo(() => createSwarm(seed, count), [seed, count])

  // Points read as light, not surface: accent-colored additive sprites with
  // tone mapping off, riding the onset envelope for opacity.
  const pointsMaterial = useMemo(
    () =>
      new THREE.PointsMaterial({
        color: palette.accent,
        size: DEFAULTS.size,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.4,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [palette.accent],
  )

  useEffect(
    () => () => {
      swarm.geometry.dispose()
      pointsMaterial.dispose()
    },
    [swarm, pointsMaterial],
  )

  useDeckFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const t = state.clock.elapsedTime
    const { positions, velocities, variance, phase, count: n } = swarm
    const bound = spread * 0.5
    const align = Math.min(1, dt * ALIGN_RATE)
    // onset is true for exactly one frame per event — the impulse lands once.
    const impulse = audioFrame.onset ? burst * Math.min(reactivity, 2) * BURST_STRENGTH : 0

    for (let i = 0; i < n; i++) {
      const i3 = i * 3
      let x = positions[i3]
      let y = positions[i3 + 1]
      let z = positions[i3 + 2]
      let vx = velocities[i3]
      let vy = velocities[i3 + 1]
      let vz = velocities[i3 + 2]

      const v = variance[i]
      const orbitW = Math.min(1, Math.max(0, orbit + (v - 0.5) * 0.5))
      const speedF = speed * (0.6 + v * 0.8)

      // Tangential circulation around Y plus a slowly rotating wander axis.
      const rxz = Math.sqrt(x * x + z * z) || 1e-6
      const a = t * DRIFT_TURN + phase[i]
      const driftW = (1 - orbitW) * DRIFT_SPEED * speedF
      const tvx = (-z / rxz) * orbitW * ORBIT_SPEED * speedF + Math.cos(a) * driftW
      const tvy = (v * 2 - 1) * 0.5 * driftW
      const tvz = (x / rxz) * orbitW * ORBIT_SPEED * speedF + Math.sin(a) * driftW
      vx += (tvx - vx) * align
      vy += (tvy - vy) * align
      vz += (tvz - vz) * align

      // Soft containment: pull back only beyond the spread bound.
      const r = Math.sqrt(x * x + y * y + z * z) || 1e-6
      if (r > bound) {
        const pull = ((r - bound) / bound) * CONTAIN_PULL * dt
        vx -= (x / r) * pull
        vy -= (y / r) * pull
        vz -= (z / r) * pull
      }
      if (impulse > 0) {
        const kick = impulse * (0.4 + v * 0.6)
        vx += (x / r) * kick
        vy += (y / r) * kick
        vz += (z / r) * kick
      }

      positions[i3] = x + vx * dt
      positions[i3 + 1] = y + vy * dt
      positions[i3 + 2] = z + vz * dt
      velocities[i3] = vx
      velocities[i3 + 1] = vy
      velocities[i3 + 2] = vz
    }

    const attr = swarm.geometry.getAttribute('position') as THREE.BufferAttribute
    attr.needsUpdate = true
    pointsMaterial.size = size
    pointsMaterial.opacity = Math.min(
      1,
      0.35 + audioFrame.onsetEnv * 0.65 * Math.min(1, reactivity),
    )
  })

  return <points geometry={swarm.geometry} material={pointsMaterial} frustumCulled={false} />
}
