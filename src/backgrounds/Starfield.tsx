// starfield: THREE.Points on a large sphere shell (inner radius 36, outside
// the camera's 2..30 orbit band) around the scene. Params: density sets the
// star count (2000 * density), depth the shell thickness, scale the point
// size, speed a slow rotation. Twinkle is a gentle whole-field opacity pulse
// (LineBasic/PointsMaterial offer no per-point alpha without a shader) plus
// per-point primary/secondary color mixing baked at build.
import { useEffect, useMemo, useRef } from 'react'
import { useDeckFrame } from '../render/useDeckFrame'
import * as THREE from 'three'
import { createRng } from '../lib/random'
import { audioBoost, type KindProps } from './common'

// Deterministic layout — backgrounds carry no seed prop (see Tunnel).
const STAR_SEED = 0x57a2ed5
const MIN_STARS = 32
const SHELL_INNER = 36

interface StarfieldData {
  geometry: THREE.BufferGeometry
  /** Per-star mix factor toward the secondary color. */
  mix: Float32Array
  /** Per-star brightness. */
  brightness: Float32Array
}

function buildStarfield(count: number, depth: number): StarfieldData {
  const outer = 40 + depth * 60
  const rng = createRng(STAR_SEED)
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const mix = new Float32Array(count)
  const brightness = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    // Uniform direction on the sphere, radius across the shell.
    const z = rng() * 2 - 1
    const theta = rng() * Math.PI * 2
    const s = Math.sqrt(1 - z * z)
    const r = THREE.MathUtils.lerp(SHELL_INNER, outer, rng())
    positions[i * 3] = s * Math.cos(theta) * r
    positions[i * 3 + 1] = s * Math.sin(theta) * r
    positions[i * 3 + 2] = z * r
    mix[i] = Math.pow(rng(), 2)
    brightness[i] = 0.55 + 0.45 * rng()
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return { geometry, mix, brightness }
}

const _starColor = new THREE.Color()

function paintStars(data: StarfieldData, primary: string, secondary: string) {
  const attr = data.geometry.getAttribute('color') as THREE.BufferAttribute
  const arr = attr.array as Float32Array
  const count = data.mix.length
  for (let i = 0; i < count; i++) {
    _starColor.set(primary).lerp(_secondary.set(secondary), data.mix[i])
    _starColor.multiplyScalar(data.brightness[i])
    arr[i * 3] = _starColor.r
    arr[i * 3 + 1] = _starColor.g
    arr[i * 3 + 2] = _starColor.b
  }
  attr.needsUpdate = true
}

const _secondary = new THREE.Color()

export function Starfield({ density, speed, depth, scale, colors }: KindProps) {
  const [primary, secondary] = colors
  const count = Math.max(MIN_STARS, Math.round(2000 * density))
  const data = useMemo(() => buildStarfield(count, depth), [count, depth])
  const material = useMemo(
    () =>
      new THREE.PointsMaterial({
        size: 0.25,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  )
  useEffect(() => {
    return () => {
      data.geometry.dispose()
      material.dispose()
    }
  }, [data, material])

  useEffect(() => {
    paintStars(data, primary, secondary)
  }, [data, primary, secondary])

  useEffect(() => {
    material.size = Math.max(0.05, 0.22 * scale)
  }, [material, scale])

  const points = useRef<THREE.Points>(null!)
  useDeckFrame((state, delta) => {
    points.current.rotation.y += delta * (0.01 + speed * 0.06) * audioBoost(speed)
    const twinkle = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 1.3)
    // (audioBoost - 1) is the speed-gated onset surge, scaled up for
    // brightness but still subtle.
    material.opacity = THREE.MathUtils.clamp(
      0.62 + 0.25 * twinkle + (audioBoost(speed) - 1) * 0.8,
      0,
      1,
    )
  })

  return <points ref={points} geometry={data.geometry} material={material} />
}
