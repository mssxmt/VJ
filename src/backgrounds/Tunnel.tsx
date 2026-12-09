// tunnel: instanced rings receding along -Z and travelling toward the
// camera, wrapping just past the object so the primary stays centered inside
// the tube. Params: density sets the ring count (8..40), depth the extent,
// speed the travel rate, scale the per-ring radius variance (applied live in
// the frame loop, so dragging it morphs instead of rebuilding). Rings
// alternate primary/secondary via instance colors.
import { useEffect, useMemo, useRef } from 'react'
import { useDeckFrame } from '../render/useDeckFrame'
import * as THREE from 'three'
import { createRng } from '../lib/random'
import { audioBoost, type KindProps } from './common'

// Deterministic layout: backgrounds carry no seed prop, so module constants
// keep every rebuild identical.
const RING_SEED = 0x5eedbac
const BASE_RADIUS = 6.5
const RING_TUBE = 0.02
const RING_SEGMENTS = 48
/** Wrap point in front of the object but inside the camera's default orbit,
 * so pops happen near the silhouette rather than mid-air. */
const RING_NEAR = 6

// Per-frame scratch (no allocation in the frame loop).
const _matrix = new THREE.Matrix4()
const _position = new THREE.Vector3()
const _scale = new THREE.Vector3()
const _quaternion = new THREE.Quaternion()
const _color = new THREE.Color()

function applyRings(
  mesh: THREE.InstancedMesh,
  jitter: Float32Array,
  scale: number,
  extent: number,
  phase: number,
): void {
  const count = jitter.length
  const spacing = extent / count
  const span = extent + spacing
  for (let i = 0; i < count; i++) {
    const z = RING_NEAR - extent + ((phase + i * spacing) % span)
    const radius =
      BASE_RADIUS * THREE.MathUtils.clamp(1 + jitter[i] * (scale - 1) * 0.6, 0.25, 3)
    _position.set(0, 0, z)
    _scale.set(radius, radius, radius)
    _matrix.compose(_position, _quaternion, _scale)
    mesh.setMatrixAt(i, _matrix)
  }
  mesh.instanceMatrix.needsUpdate = true
}

export function Tunnel({ density, speed, depth, scale, colors }: KindProps) {
  const [primary, secondary] = colors
  const count = Math.round(THREE.MathUtils.clamp(8 + density * 32, 8, 40))

  const { mesh, jitter } = useMemo(() => {
    const geometry = new THREE.TorusGeometry(1, RING_TUBE, 6, RING_SEGMENTS)
    const material = new THREE.MeshBasicMaterial({ toneMapped: false })
    const m = new THREE.InstancedMesh(geometry, material, count)
    // Per-instance matrices move rings far past the unit-torus bounds every
    // frame — never let the frustum cull the tunnel.
    m.frustumCulled = false
    const rng = createRng(RING_SEED)
    const j = new Float32Array(count)
    for (let i = 0; i < count; i++) j[i] = rng() * 2 - 1
    applyRings(m, j, 1, THREE.MathUtils.lerp(48, 200, 0.5), 0)
    return { mesh: m, jitter: j }
  }, [count])

  useEffect(() => {
    return () => {
      mesh.geometry.dispose()
      mesh.material.dispose()
      mesh.dispose()
    }
  }, [mesh])

  useEffect(() => {
    for (let i = 0; i < count; i++) {
      _color.set(i % 2 === 0 ? primary : secondary)
      mesh.setColorAt(i, _color)
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [mesh, count, primary, secondary])

  const phase = useRef(0)
  useDeckFrame((_, delta) => {
    const extent = THREE.MathUtils.lerp(48, 200, depth)
    phase.current += delta * speed * 10 * audioBoost(speed)
    applyRings(mesh, jitter, scale, extent, phase.current)
  })

  return <primitive object={mesh} />
}
