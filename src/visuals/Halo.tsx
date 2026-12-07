// Halo — concentric precessing rings around the object, one spectrum band
// per ring (inner = bass, outer = treble). A single instanced torus: every
// ring is one instance, its band drives a radius pulse and its own emissive
// gain (instanceGlow.ts). Rings tilt off the plane by a seeded axis so a slow
// precession reads as a gyroscope rather than a flat target.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useDeckFrame } from '../render/useDeckFrame'
import { audioFrame } from '../audio/frame'
import { SPECTRUM_BINS } from '../audio/bands'
import { createRng } from '../lib/random'
import { createPresetMaterial, presetMaterialParams } from './materials'
import { SECONDARY_LAYER_KINDS } from './registry'
import { addGlowAttribute, withInstanceGlow } from './instanceGlow'
import { bandLevel } from './spectrumMap'
import type { LayerVisualProps } from './types'

const DEFAULTS: Record<string, number> = Object.fromEntries(
  SECONDARY_LAYER_KINDS.rings.params.map((d) => [d.id, d.default]),
)

const PRECESS_RATE = 0.4 // rad/s at speed = 1
const PULSE_LIFT = 0.12 // radius fraction at full band level x react
const GLOW_LIFT = 3

interface Ring {
  /** Unit tilt axis in XZ; the ring leans about it by `lean` x tilt. */
  axis: THREE.Vector3
  lean: number
  direction: 1 | -1
  phase: number
}

function buildRings(seed: number, count: number): Ring[] {
  const rng = createRng((seed ^ 0x51ed27) >>> 0)
  return Array.from({ length: count }, () => {
    const a = rng() * Math.PI * 2
    return {
      axis: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)),
      lean: (0.15 + rng() * 0.85) * (Math.PI / 2),
      direction: rng() < 0.5 ? -1 : 1,
      phase: rng() * Math.PI * 2,
    }
  })
}

const _q = new THREE.Quaternion()
const _spin = new THREE.Quaternion()
const _scale = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _origin = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)

export function Halo({ seed, params, palette, material: preset, reactivity }: LayerVisualProps) {
  const count = Math.min(32, Math.max(3, Math.round(params.count ?? DEFAULTS.count)))
  const radius = params.radius ?? DEFAULTS.radius
  const spread = params.spread ?? DEFAULTS.spread
  const tilt = params.tilt ?? DEFAULTS.tilt
  const speed = params.speed ?? DEFAULTS.speed
  const react = params.react ?? DEFAULTS.react

  // Thin enough to read as a drawn line at 4K, thick enough to catch light.
  const geometry = useMemo(() => {
    const g = new THREE.TorusGeometry(1, 0.008, 6, 160).rotateX(Math.PI / 2)
    addGlowAttribute(g, count)
    return g
  }, [count])
  useEffect(() => () => geometry.dispose(), [geometry])
  const material = useMemo(() => {
    const m = withInstanceGlow(createPresetMaterial(preset, palette))
    m.emissiveIntensity = 1
    return m
  }, [preset, palette])
  useEffect(() => () => material.dispose(), [material])
  const baseGlow = useMemo(() => presetMaterialParams(preset, palette).emissiveIntensity, [preset, palette])
  const rings = useMemo(() => buildRings(seed, count), [seed, count])
  const meshRef = useRef<THREE.InstancedMesh>(null!)
  const angle = useRef(0)

  const write = (t: number, resp: number) => {
    const mesh = meshRef.current
    if (!mesh) return
    const glow = geometry.getAttribute('instGlow') as THREE.InstancedBufferAttribute
    const inner = radius * (1 - 0.85 * spread)
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i]
      const u = rings.length === 1 ? 0 : i / (rings.length - 1)
      const binsPer = SPECTRUM_BINS / rings.length
      const level = bandLevel(audioFrame.spectrum, i * binsPer, (i + 1) * binsPer)
      const r = (inner + (radius - inner) * u) * (1 + level * react * resp * PULSE_LIFT)
      _q.setFromAxisAngle(ring.axis, ring.lean * tilt)
      _spin.setFromAxisAngle(_up, ring.direction * angle.current * (0.6 + u * 0.8) + ring.phase)
      _q.premultiply(_spin)
      _scale.setScalar(r)
      _m.compose(_origin, _q, _scale)
      mesh.setMatrixAt(i, _m)
      glow.setX(i, baseGlow + level * react * resp * GLOW_LIFT + 0.05 * Math.sin(t * 0.7 + ring.phase))
    }
    mesh.instanceMatrix.needsUpdate = true
    glow.needsUpdate = true
  }

  useLayoutEffect(() => {
    write(0, 0)
  })

  useDeckFrame((state, delta) => {
    angle.current += speed * PRECESS_RATE * Math.min(delta, 0.05)
    write(state.clock.elapsedTime, Math.min(1, reactivity))
  })

  return <instancedMesh ref={meshRef} args={[geometry, material, count]} frustumCulled={false} />
}
