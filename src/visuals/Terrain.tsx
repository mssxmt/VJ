// Terrain — a spectrogram landscape under the object. Each new row is the
// current spectrum (bass along the centre line, treble toward the edges)
// mixed with seeded ridges; rows scroll across the grid so the music leaves a
// mountain range behind it. Rows step at ROWS_PER_SECOND x speed and the mesh
// slides by the fractional row between steps, so the motion stays smooth.
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useDeckFrame } from '../render/useDeckFrame'
import { audioFrame } from '../audio/frame'
import { SPECTRUM_BINS } from '../audio/bands'
import { createPresetMaterial, presetMaterialParams } from './materials'
import { SECONDARY_LAYER_KINDS } from './registry'
import { bandLevel } from './spectrumMap'
import type { LayerVisualProps } from './types'

const DEFAULTS: Record<string, number> = Object.fromEntries(
  SECONDARY_LAYER_KINDS.terrain.params.map((d) => [d.id, d.default]),
)

const ROWS_PER_SECOND = 10
/** Below the object's envelope (grammars frame to radius ~3). Layer position
 *  still moves it; this is only where an untouched layer starts. */
const FLOOR_Y = -3.2
const GLOW_LIFT = 1.2

function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/** Smooth value noise, 0..1. */
function noise2(x: number, y: number, seed: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const fx = x - xi
  const fy = y - yi
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const a = hash2(xi, yi, seed)
  const b = hash2(xi + 1, yi, seed)
  const c = hash2(xi, yi + 1, seed)
  const d = hash2(xi + 1, yi + 1, seed)
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

/** Ridged two-octave noise: sharp crests read as mountains, not blobs. */
function ridge(x: number, y: number, seed: number): number {
  const r1 = 1 - Math.abs(noise2(x, y, seed) * 2 - 1)
  const r2 = 1 - Math.abs(noise2(x * 2.3, y * 2.3, seed + 17) * 2 - 1)
  return r1 * r1 * 0.7 + r2 * r2 * 0.3
}

/** Write one terrain row: the spectrum folded across the columns (bass on
 *  the centre line) blended with seeded ridges by `rough`. */
function fillRow(
  target: Float32Array, offset: number, row: number, resp: number,
  detail: number, seed: number, rough: number,
): void {
  const side = detail + 1
  const binWidth = SPECTRUM_BINS / Math.ceil(side / 2)
  for (let c = 0; c < side; c++) {
    const from = Math.abs(c / detail - 0.5) * 2 * (SPECTRUM_BINS - binWidth)
    const level = bandLevel(audioFrame.spectrum, from, from + binWidth) * resp
    target[offset + c] = level * (1 - rough * 0.5) + ridge(c * 0.22, row * 0.22, seed) * rough * 0.9
  }
}

export function Terrain({ seed, params, palette, material: preset, reactivity }: LayerVisualProps) {
  const detail = Math.min(96, Math.max(16, Math.round(params.detail ?? DEFAULTS.detail)))
  const size = params.size ?? DEFAULTS.size
  const height = params.height ?? DEFAULTS.height
  const speed = params.speed ?? DEFAULTS.speed
  const rough = params.rough ?? DEFAULTS.rough
  const side = detail + 1

  const geometry = useMemo(() => {
    // Unit plane in XZ; vertex row 0 is the far edge (z = -0.5).
    const g = new THREE.PlaneGeometry(1, 1, detail, detail).rotateX(-Math.PI / 2)
    ;(g.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage)
    return g
  }, [detail])
  useEffect(() => () => geometry.dispose(), [geometry])
  const material = useMemo(() => createPresetMaterial(preset, palette), [preset, palette])
  useEffect(() => () => material.dispose(), [material])
  const baseGlow = useMemo(() => presetMaterialParams(preset, palette).emissiveIntensity, [preset, palette])

  // history[r * side + c]: raw level for row r (0 = newest). Seeded with a
  // full silent field so a quiet room still shows the landscape.
  const state = useMemo(() => {
    const history = new Float32Array(side * side)
    const edge = new Float32Array(side)
    for (let i = 0; i < side; i++) edge[i] = Math.sqrt(Math.sin((Math.PI * i) / detail))
    let row = 0
    for (let r = side - 1; r >= 0; r--) fillRow(history, r * side, row++, 0, detail, seed, rough)
    return { history, edge, row, acc: 0 }
  }, [side, detail, seed, rough])

  const meshRef = useRef<THREE.Mesh>(null!)

  useDeckFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const resp = Math.min(1.5, reactivity)
    const { history, edge } = state
    state.acc += speed * ROWS_PER_SECOND * dt
    let steps = Math.min(side, Math.floor(state.acc))
    state.acc -= Math.floor(state.acc)
    while (steps-- > 0) {
      history.copyWithin(side, 0, (side - 1) * side)
      fillRow(history, 0, state.row++, resp, detail, seed, rough)
    }
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute
    for (let r = 0; r < side; r++) {
      const wr = edge[r]
      for (let c = 0; c < side; c++) {
        pos.setY(r * side + c, history[r * side + c] * height * wr * edge[c])
      }
    }
    pos.needsUpdate = true
    if (!material.wireframe) geometry.computeVertexNormals()
    // Slide by the fractional row so the 10 rows/s steps read as motion.
    meshRef.current.position.z = (state.acc * size) / detail
    material.emissiveIntensity = baseGlow + audioFrame.rms * GLOW_LIFT * resp
  })

  return (
    <mesh ref={meshRef} geometry={geometry} material={material} scale={[size, 1, size]} position={[0, FLOOR_Y, 0]} frustumCulled={false} />
  )
}
