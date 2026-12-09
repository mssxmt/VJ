// gradient: vertical two-color mix on a giant inverted sphere (radius 60,
// well outside the camera's 2..30 orbit band) so the backdrop wraps any
// camera angle. Params: density softens the horizon band, speed drifts the
// mix point, scale biases it up/down. depth is unused (flat backdrop).
import { useEffect, useMemo, useRef } from 'react'
import { useDeckFrame } from '../render/useDeckFrame'
import * as THREE from 'three'
import { audioBoost, type KindProps } from './common'

export const BACKDROP_RADIUS = 60

const VERTEX_SHADER = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uSoft;
uniform float uMix;
varying vec3 vDir;
void main() {
  float h = normalize(vDir).y * 0.5 + 0.5;
  float t = smoothstep(uMix - uSoft, uMix + uSoft, h);
  gl_FragColor = vec4(mix(uColorA, uColorB, t), 1.0);
}
`

export function Gradient({ density, speed, scale, colors }: KindProps) {
  const [primary, secondary] = colors
  const geometry = useMemo(() => new THREE.SphereGeometry(BACKDROP_RADIUS, 32, 16), [])
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: true,
        uniforms: {
          uColorA: { value: new THREE.Color() },
          uColorB: { value: new THREE.Color() },
          uSoft: { value: 0.2 },
          uMix: { value: 0.5 },
        },
      }),
    [],
  )
  useEffect(() => {
    return () => {
      geometry.dispose()
      material.dispose()
    }
  }, [geometry, material])

  useEffect(() => {
    const a = material.uniforms.uColorA.value as THREE.Color
    const b = material.uniforms.uColorB.value as THREE.Color
    a.set(primary)
    b.set(secondary)
  }, [material, primary, secondary])

  const mixBase = useRef(0.5)
  useEffect(() => {
    // density: diffuse wash (0) -> crisp horizon (1); scale biases the
    // horizon away from center (default 1 stays centered).
    material.uniforms.uSoft.value = THREE.MathUtils.lerp(0.4, 0.02, density)
    mixBase.current = THREE.MathUtils.clamp(0.5 + (scale - 1) * 0.12, 0.15, 0.85)
  }, [material, density, scale])

  const phase = useRef(0)
  useDeckFrame((_, delta) => {
    // Integrate phase instead of using absolute time so speed edits never
    // jump the band; frame-rate independent by construction.
    phase.current += delta * speed * 0.5 * audioBoost(speed)
    material.uniforms.uMix.value = mixBase.current + Math.sin(phase.current) * 0.12
  })

  return <mesh geometry={geometry} material={material} />
}
