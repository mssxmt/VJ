// grid: scrolling floor grid as one LineSegments draw with a preallocated
// vertex buffer. Params: density sets the line count, depth the extent (and
// with it the fade horizon), speed scrolls the floor toward the camera.
// LineBasicMaterial has no per-vertex alpha, so the distance fade is baked
// into vertex colors — fading to black, which matches the cleared canvas
// behind the grid.
import { useEffect, useMemo, useRef } from 'react'
import { useDeckFrame } from '../render/useDeckFrame'
import * as THREE from 'three'
import { audioBoost, type KindProps } from './common'

/** Floor sits slightly below the object so it reads as a stage, not a slice
 * through the model. */
const GRID_Y = -3
/** Every Nth line picks up the secondary color; also the wrap period, so the
 * accent rhythm survives the scroll. */
const ACCENT_EVERY = 4

/** Per-vertex distance fade (smoothstep in [start, end]). */
function distanceFade(dist: number, start: number, end: number): number {
  const t = THREE.MathUtils.clamp((dist - start) / (end - start), 0, 1)
  return 1 - t * t * (3 - 2 * t)
}

interface GridData {
  geometry: THREE.BufferGeometry
  /** Per-vertex brightness from the center out. */
  fade: Float32Array
  /** Per-line accent flag (secondary color). */
  accent: Uint8Array
  /** Lines per axis, including the wrap margin. */
  linesPerAxis: number
  /** Translation period that keeps the accent rhythm seamless. */
  accentPeriod: number
}

function buildGrid(density: number, depth: number): GridData {
  const lines = Math.round(THREE.MathUtils.lerp(10, 56, density))
  const extent = THREE.MathUtils.lerp(24, 96, depth)
  const spacing = (extent * 2) / (lines - 1)
  const accentPeriod = ACCENT_EVERY * spacing
  const half = extent + spacing * (ACCENT_EVERY + 1)
  const linesPerAxis = Math.floor((half * 2) / spacing) + 1
  const totalLines = linesPerAxis * 2

  const positions = new Float32Array(totalLines * 2 * 3)
  const colors = new Float32Array(totalLines * 2 * 3)
  const fade = new Float32Array(totalLines * 2)
  const accent = new Uint8Array(totalLines)

  for (let axis = 0; axis < 2; axis++) {
    for (let i = 0; i < linesPerAxis; i++) {
      const c = -half + i * spacing
      const line = axis * linesPerAxis + i
      // Accent lines sit on world multiples of the wrap period.
      const nearest = Math.round(c / accentPeriod) * accentPeriod
      accent[line] = Math.abs(c - nearest) < spacing * 0.25 ? 1 : 0
      for (let v = 0; v < 2; v++) {
        const vi = line * 2 + v
        const x = axis === 0 ? (v === 0 ? -half : half) : c
        const z = axis === 0 ? c : v === 0 ? -half : half
        positions[vi * 3] = x
        positions[vi * 3 + 1] = 0
        positions[vi * 3 + 2] = z
        fade[vi] = distanceFade(Math.hypot(x, z), extent * 0.45, extent * 0.85)
      }
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return { geometry, fade, accent, linesPerAxis, accentPeriod }
}

const _lineColor = new THREE.Color()

const _floor = new THREE.Color()

/** Hairlines need a luminance floor to read at all: the scene's default
 *  background colors are near-black, and black lines on a black backdrop are
 *  invisible. Lift very dark line colors toward white until they clear the
 *  floor; brighter user choices pass through untouched. */
function visibleLine(color: THREE.Color): THREE.Color {
  const luma = (color.r + color.g + color.b) / 3
  if (luma >= 0.22) return color
  _floor.set(1, 1, 1)
  return color.lerp(_floor, (0.22 - luma) / Math.max(0.001, 1 - luma))
}

function paintGrid(data: GridData, primary: string, secondary: string) {
  const attr = data.geometry.getAttribute('color') as THREE.BufferAttribute
  const arr = attr.array as Float32Array
  const totalLines = data.accent.length
  for (let line = 0; line < totalLines; line++) {
    _lineColor.set(data.accent[line] ? secondary : primary)
    visibleLine(_lineColor)
    for (let v = 0; v < 2; v++) {
      const vi = line * 2 + v
      const f = data.fade[vi]
      arr[vi * 3] = _lineColor.r * f
      arr[vi * 3 + 1] = _lineColor.g * f
      arr[vi * 3 + 2] = _lineColor.b * f
    }
  }
  attr.needsUpdate = true
}

export function Grid({ density, speed, depth, colors }: KindProps) {
  const [primary, secondary] = colors
  const data = useMemo(() => buildGrid(density, depth), [density, depth])
  const material = useMemo(
    () => new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }),
    [],
  )
  useEffect(() => {
    return () => {
      data.geometry.dispose()
      material.dispose()
    }
  }, [data, material])

  useEffect(() => {
    paintGrid(data, primary, secondary)
  }, [data, primary, secondary])

  const lines = useRef<THREE.LineSegments>(null!)
  useEffect(() => {
    lines.current.position.set(0, GRID_Y, 0)
  }, [])

  const offset = useRef(0)
  useDeckFrame((_, delta) => {
    // Scroll toward the camera (+Z) and wrap on the accent period — the
    // margin rows past the fade keep the snap invisible.
    offset.current += delta * speed * 6 * audioBoost(speed)
    lines.current.position.z = offset.current % data.accentPeriod
  })

  return <lineSegments ref={lines} geometry={data.geometry} material={material} />
}
