// Instanced geometric sculpture — one deterministic base solid (box /
// icosahedron / octahedron / torus, picked per seed) arranged as a cloud,
// ring or lattice. Structural params (count/spread/arrangement/jitter) place
// instances once; per-frame work is a staggered low-band scale pulse, a
// high-band emissive lift and continuous group spin. No per-frame allocation.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useDeckFrame } from '../render/useDeckFrame'
import * as THREE from 'three'
import { audioFrame } from '../audio/frame'
import { HIGH_BAND, KICK_BAND } from '../audio/bands'
import { createRng } from '../lib/random'
import { createPresetMaterial, presetMaterialParams } from './materials'
import { SECONDARY_LAYER_KINDS } from './registry'
import type { LayerVisualProps } from './types'

const DEFAULTS: Record<string, number> = Object.fromEntries(
  SECONDARY_LAYER_KINDS.primitives.params.map((d) => [d.id, d.default]),
)

const SPIN_RATE = 0.55 // rad/s at |spin| = 1
const PULSE_LIFT = 0.6 // max extra scale at pulse = reactivity = low = 1
const PULSE_WAVE = 2.2 // rad/s of the per-instance stagger wave
const EMISSIVE_LIFT = 1.4 // high-band emissive boost at reactivity = 1

interface Placement {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  baseScale: number
  phase: number
}

function createBaseGeometry(seed: number): THREE.BufferGeometry {
  const shape = Math.floor(createRng(seed)() * 4)
  switch (shape) {
    case 0:
      return new THREE.BoxGeometry(1, 1, 1)
    case 1:
      return new THREE.IcosahedronGeometry(0.62)
    case 2:
      return new THREE.OctahedronGeometry(0.68)
    default:
      return new THREE.TorusGeometry(0.48, 0.18, 10, 24)
  }
}

function createPlacements(
  seed: number,
  count: number,
  spread: number,
  arrangement: number,
  jitter: number,
): Placement[] {
  // Own rng stream, disjoint from the shape pick, so extra draws here can
  // never reshuffle which solid a seed selects.
  const rng = createRng((seed ^ 0x9e3779b9) >>> 0)
  const radius = spread * 0.5
  const gridSide = Math.ceil(Math.sqrt(count))
  const gridSpacing = spread / gridSide
  const euler = new THREE.Euler()
  const out: Placement[] = []

  for (let i = 0; i < count; i++) {
    let x: number, y: number, z: number
    if (arrangement === 1) {
      // Ring: even angular spacing around XZ, jittered in angle/radius/height.
      const angle = (i / count) * Math.PI * 2 + (rng() - 0.5) * jitter * 1.4
      const r = radius * (1 + (rng() - 0.5) * jitter * 0.6)
      x = Math.cos(angle) * r
      z = Math.sin(angle) * r
      y = (rng() - 0.5) * jitter * radius * 0.7
    } else if (arrangement === 2) {
      // Grid: centered square lattice filling the spread, jittered in depth.
      const col = i % gridSide
      const row = Math.floor(i / gridSide)
      x = (col - (gridSide - 1) / 2) * gridSpacing
      y = (row - (gridSide - 1) / 2) * gridSpacing
      z = (rng() - 0.5) * jitter * gridSpacing * 1.5
    } else {
      // Cloud: uniform in a sphere of the given spread.
      const theta = rng() * Math.PI * 2
      const cosPhi = rng() * 2 - 1
      const sinPhi = Math.sqrt(1 - cosPhi * cosPhi)
      const r = radius * Math.cbrt(rng())
      x = r * sinPhi * Math.cos(theta)
      y = r * cosPhi
      z = r * sinPhi * Math.sin(theta)
    }
    euler.set(rng() * Math.PI * 2, rng() * Math.PI * 2, rng() * Math.PI * 2)
    out.push({
      position: new THREE.Vector3(x, y, z),
      quaternion: new THREE.Quaternion().setFromEuler(euler),
      baseScale: 0.7 + rng() * 0.6,
      phase: rng() * Math.PI * 2,
    })
  }
  return out
}

// Scratch objects for the matrix pass — reused, never per-frame allocated.
const _scale = new THREE.Vector3()
const _matrix = new THREE.Matrix4()

function writeMatrices(
  mesh: THREE.InstancedMesh,
  placements: Placement[],
  size: number,
  wave: number,
  t: number,
): void {
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i]
    const s = size * p.baseScale * (1 + wave * (0.5 + 0.5 * Math.sin(t * PULSE_WAVE + p.phase)))
    _scale.setScalar(s)
    _matrix.compose(p.position, p.quaternion, _scale)
    mesh.setMatrixAt(i, _matrix)
  }
  mesh.instanceMatrix.needsUpdate = true
}

export function Primitives({ seed, params, palette, material: preset, reactivity }: LayerVisualProps) {
  const count = Math.min(120, Math.max(4, Math.round(params.count ?? DEFAULTS.count)))
  const size = params.size ?? DEFAULTS.size
  const spread = params.spread ?? DEFAULTS.spread
  const arrangement = Math.min(2, Math.max(0, Math.round(params.arrangement ?? DEFAULTS.arrangement)))
  const jitter = params.jitter ?? DEFAULTS.jitter
  const spin = params.spin ?? DEFAULTS.spin
  const pulse = params.pulse ?? DEFAULTS.pulse

  const geometry = useMemo(() => createBaseGeometry(seed), [seed])
  useEffect(() => () => geometry.dispose(), [geometry])

  const surfaceMaterial = useMemo(() => createPresetMaterial(preset, palette), [preset, palette])
  useEffect(() => () => surfaceMaterial.dispose(), [surfaceMaterial])
  const baseEmissive = useMemo(
    () => presetMaterialParams(preset, palette).emissiveIntensity,
    [preset, palette],
  )

  const placements = useMemo(
    () => createPlacements(seed, count, spread, arrangement, jitter),
    [seed, count, spread, arrangement, jitter],
  )

  const spinRef = useRef<THREE.Group>(null!)
  const meshRef = useRef<THREE.InstancedMesh>(null!)

  // Seed baseline matrices before paint so a structural change never shows
  // every instance piled at the origin for one render.
  useLayoutEffect(() => {
    if (meshRef.current) writeMatrices(meshRef.current, placements, size, 0, 0)
  }, [placements, size, meshRef])

  useDeckFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const resp = Math.min(1, reactivity)
    const wave = audioFrame.bands[KICK_BAND] * pulse * resp * PULSE_LIFT
    // wave === 0 leaves the baseline the layout effect already wrote in place.
    if (wave > 0) {
      writeMatrices(meshRef.current, placements, size, wave, state.clock.elapsedTime)
    }
    spinRef.current.rotation.y += spin * SPIN_RATE * dt
    surfaceMaterial.emissiveIntensity =
      baseEmissive + audioFrame.bands[HIGH_BAND] * resp * EMISSIVE_LIFT
  })

  return (
    <group ref={spinRef}>
      <instancedMesh ref={meshRef} args={[geometry, surfaceMaterial, count]} frustumCulled={false} />
    </group>
  )
}
