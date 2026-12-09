// Curling light ribbons — each strand is a TubeGeometry swept along a
// deterministic Catmull-Rom curve in its own oriented frame. Shape params
// (seed/strands/length/width/curl) rebuild geometry; per-frame work is only
// group spin + audio pulse scale, per-strand axial twist and emissive shimmer.
import { useEffect, useMemo, useRef } from 'react'
import { useDeckFrame } from '../render/useDeckFrame'
import * as THREE from 'three'
import { audioFrame } from '../audio/frame'
import { HIGH_BAND, KICK_BAND } from '../audio/bands'
import { createRng } from '../lib/random'
import { createPresetMaterial } from './materials'
import { SECONDARY_LAYER_KINDS } from './registry'
import type { LayerVisualProps, MaterialPreset, Palette } from './types'

const DEFAULTS: Record<string, number> = Object.fromEntries(
  SECONDARY_LAYER_KINDS.ribbons.params.map((d) => [d.id, d.default]),
)

const SPIN_RATE = 0.25 // rad/s at speed = 1
const TWIST_RATE = 1.2 // rad/s strand-axial rotation at twist = 1
const SHIMMER_LIFT = 1 // emissive boost at shimmer = high = reactivity = 1
const RADIAL_SEGMENTS = 6
const MAX_TUBULAR_SEGMENTS = 180

interface Strand {
  geometry: THREE.TubeGeometry
  material: THREE.MeshStandardMaterial
  /** Strand frame; local +Z is the long axis the twist rotates around. */
  quaternion: THREE.Quaternion
  phase: number
}

interface RibbonBuild {
  strands: Strand[]
  baseEmissive: number
}

function buildStrand(
  seed: number,
  index: number,
  length: number,
  width: number,
  curl: number,
  base: THREE.MeshStandardMaterial,
): Strand {
  // Independent stream per strand: growing the strand count leaves earlier
  // strands identical.
  const rng = createRng((seed ^ ((index + 1) * 0x9e3779b9)) >>> 0)
  const heading = rng() * Math.PI * 2
  const pitch = (rng() - 0.5) * 1.2
  const u = new THREE.Vector3(
    Math.cos(heading) * Math.cos(pitch),
    Math.sin(pitch),
    Math.sin(heading) * Math.cos(pitch),
  )
  const up = Math.abs(u.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)
  const v1 = new THREE.Vector3().crossVectors(u, up).normalize()
  const v2 = new THREE.Vector3().crossVectors(u, v1).normalize()

  const span = 3 + length * 0.3
  const amplitude = curl * (1 + rng() * 0.8)
  const f1 = 0.3 + rng() * 0.5
  const f2 = 0.8 + rng() * 0.9
  const p1 = rng() * Math.PI * 2
  const p2 = rng() * Math.PI * 2
  const p3 = rng() * Math.PI * 2
  const phase = rng() * Math.PI * 2

  // Curve in the strand's local frame: long axis +Z, curl wander in XY.
  const points: THREE.Vector3[] = []
  for (let k = 0; k < length; k++) {
    const along = (k / (length - 1) - 0.5) * span
    const off1 = amplitude * (Math.sin(k * f1 + p1) * 0.7 + Math.sin(k * f2 + p2) * 0.3)
    const off2 = amplitude * 0.5 * Math.sin(k * f1 * 0.6 + p3)
    points.push(new THREE.Vector3(off1, off2, along))
  }
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5)
  const geometry = new THREE.TubeGeometry(
    curve,
    Math.min(MAX_TUBULAR_SEGMENTS, (length - 1) * 6),
    width * 0.5,
    RADIAL_SEGMENTS,
    false,
  )
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(v1, v2, u),
  )
  return { geometry, material: index === 0 ? base : base.clone(), quaternion, phase }
}

function buildRibbons(
  seed: number,
  strandCount: number,
  length: number,
  width: number,
  curl: number,
  preset: MaterialPreset,
  palette: Palette,
): RibbonBuild {
  // One base material from the shared preset system; strand 0 uses it and
  // the rest clone it so shimmer can diverge per strand.
  const base = createPresetMaterial(preset, palette)
  const strands: Strand[] = []
  for (let s = 0; s < strandCount; s++) {
    strands.push(buildStrand(seed, s, length, width, curl, base))
  }
  return { strands, baseEmissive: base.emissiveIntensity }
}

export function Ribbons({ seed, params, palette, material: preset, reactivity }: LayerVisualProps) {
  const strandCount = Math.min(24, Math.max(1, Math.round(params.strands ?? DEFAULTS.strands)))
  const length = Math.min(40, Math.max(4, Math.round(params.length ?? DEFAULTS.length)))
  const width = params.width ?? DEFAULTS.width
  const curl = params.curl ?? DEFAULTS.curl
  const twist = params.twist ?? DEFAULTS.twist
  const speed = params.speed ?? DEFAULTS.speed
  const shimmer = params.shimmer ?? DEFAULTS.shimmer

  // width/curl shape the tube itself, so they rebuild here despite being
  // registry-continuous — but never per frame.
  const build = useMemo(
    () => buildRibbons(seed, strandCount, length, width, curl, preset, palette),
    [seed, strandCount, length, width, curl, preset, palette],
  )
  useEffect(
    () => () => {
      for (const s of build.strands) {
        s.geometry.dispose()
        s.material.dispose()
      }
    },
    [build],
  )

  const spinRef = useRef<THREE.Group>(null!)
  const strandMeshes = useRef<(THREE.Mesh | null)[]>([])

  useDeckFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const t = state.clock.elapsedTime
    const resp = Math.min(1, reactivity)
    const group = spinRef.current
    group.rotation.y += speed * SPIN_RATE * dt
    // Ribbons carry no pulse param; reactivity stands in for it.
    group.scale.setScalar(1 + audioFrame.bands[KICK_BAND] * 0.2 * resp)

    const lift = audioFrame.bands[HIGH_BAND] * shimmer * resp * SHIMMER_LIFT
    const strands = build.strands
    const meshes = strandMeshes.current
    for (let i = 0; i < strands.length; i++) {
      const m = meshes[i]
      if (!m) continue
      const s = strands[i]
      m.rotation.z = t * twist * TWIST_RATE + s.phase
      s.material.emissiveIntensity =
        build.baseEmissive + lift * (0.5 + 0.5 * Math.sin(t * (1.2 + i * 0.23) + s.phase))
    }
  })

  return (
    <group ref={spinRef}>
      {build.strands.map((s, i) => (
        <group key={i} quaternion={s.quaternion}>
          <mesh
            ref={(m) => {
              strandMeshes.current[i] = m
            }}
            geometry={s.geometry}
            material={s.material}
          />
        </group>
      ))}
    </group>
  )
}
