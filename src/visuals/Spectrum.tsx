// Spectrum — the audio spectrum drawn as instanced bars around the object.
// Layouts: 0 crown (bars stand on a circle), 1 sun (bars lie flat and grow
// outward), 2 wall (a mirrored line behind the object). Bars are folded so
// the bass sits at the front/centre and the seam never jumps bass->treble.
// Heights fall back slowly (peak-hold feel) so a dense mix still reads.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useDeckFrame } from '../render/useDeckFrame'
import { audioFrame } from '../audio/frame'
import { SPECTRUM_BINS } from '../audio/bands'
import { createPresetMaterial, presetMaterialParams } from './materials'
import { SECONDARY_LAYER_KINDS } from './registry'
import { addGlowAttribute, withInstanceGlow } from './instanceGlow'
import { bandLevel, foldedPosition } from './spectrumMap'
import type { LayerVisualProps } from './types'

const DEFAULTS: Record<string, number> = Object.fromEntries(
  SECONDARY_LAYER_KINDS.spectrum.params.map((d) => [d.id, d.default]),
)

const SPIN_RATE = 0.35
const FALL_PER_SECOND = 1.6 // level units/s a bar may drop
const GLOW_LIFT = 2.6
const MIN_HEIGHT = 0.04

const _pos = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _scale = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _x = new THREE.Vector3(1, 0, 0)
const _y = new THREE.Vector3(0, 1, 0)
/** Lays a bar's growth axis (+Y) along +Z; the azimuth turn then aims it outward. */
const _lay = new THREE.Quaternion().setFromAxisAngle(_x, Math.PI / 2)

export function Spectrum({ params, palette, material: preset, reactivity }: LayerVisualProps) {
  const bars = Math.min(96, Math.max(16, Math.round(params.bars ?? DEFAULTS.bars)))
  const layout = Math.min(2, Math.max(0, Math.round(params.layout ?? DEFAULTS.layout)))
  const radius = params.radius ?? DEFAULTS.radius
  const height = params.height ?? DEFAULTS.height
  const width = params.width ?? DEFAULTS.width
  const spin = params.spin ?? DEFAULTS.spin

  // Unit box with its base at the origin so scale.y grows it from the floor.
  const geometry = useMemo(() => {
    const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    addGlowAttribute(g, bars)
    return g
  }, [bars])
  useEffect(() => () => geometry.dispose(), [geometry])
  const material = useMemo(() => {
    const m = withInstanceGlow(createPresetMaterial(preset, palette))
    m.emissiveIntensity = 1
    return m
  }, [preset, palette])
  useEffect(() => () => material.dispose(), [material])
  const baseGlow = useMemo(() => presetMaterialParams(preset, palette).emissiveIntensity, [preset, palette])
  const levels = useMemo(() => new Float32Array(bars), [bars])
  const meshRef = useRef<THREE.InstancedMesh>(null!)
  const groupRef = useRef<THREE.Group>(null!)

  const write = () => {
    const mesh = meshRef.current
    if (!mesh) return
    const glow = geometry.getAttribute('instGlow') as THREE.InstancedBufferAttribute
    for (let i = 0; i < bars; i++) {
      const level = levels[i]
      const h = MIN_HEIGHT + level * height
      if (layout === 2) {
        // Wall: mirrored line, bass in the middle.
        const x = (i / (bars - 1) - 0.5) * radius * 2
        _pos.set(x, -height * 0.5, -radius * 0.35)
        _q.identity()
        _scale.set(width, h, width)
      } else {
        const a = (i / bars) * Math.PI * 2
        if (layout === 1) {
          // Sun: bars lie in the XZ plane pointing outward from the radius.
          _pos.set(Math.sin(a) * radius, 0, Math.cos(a) * radius)
          _q.setFromAxisAngle(_y, a).multiply(_lay)
        } else {
          _pos.set(Math.sin(a) * radius, -height * 0.4, Math.cos(a) * radius)
          _q.setFromAxisAngle(_y, a)
        }
        _scale.set(width, h, width)
      }
      _m.compose(_pos, _q, _scale)
      mesh.setMatrixAt(i, _m)
      glow.setX(i, baseGlow + level * GLOW_LIFT)
    }
    mesh.instanceMatrix.needsUpdate = true
    glow.needsUpdate = true
  }

  useLayoutEffect(() => {
    write()
  })

  useDeckFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const resp = Math.min(1.5, reactivity)
    const binWidth = SPECTRUM_BINS / Math.ceil(bars / 2)
    for (let i = 0; i < bars; i++) {
      const pos = layout === 2 ? Math.abs(i / (bars - 1) - 0.5) * 2 : foldedPosition(i, bars)
      const from = pos * (SPECTRUM_BINS - binWidth)
      const target = Math.min(1.2, bandLevel(audioFrame.spectrum, from, from + binWidth) * resp)
      levels[i] = target > levels[i] ? target : Math.max(target, levels[i] - FALL_PER_SECOND * dt)
    }
    write()
    if (layout !== 2) groupRef.current.rotation.y += spin * SPIN_RATE * dt
    else groupRef.current.rotation.y = 0
  })

  return (
    <group ref={groupRef}>
      <instancedMesh ref={meshRef} args={[geometry, material, bars]} frustumCulled={false} />
    </group>
  )
}
