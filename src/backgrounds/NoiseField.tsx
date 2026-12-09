// noiseField: cheap FBM-style hash noise on the same giant inverted sphere
// as the gradient, tinted between the two palette colors. Params: density
// controls contrast (tight wisps vs soft haze), scale the pattern frequency,
// speed a slow drift. depth is unused (flat backdrop).
import { useEffect, useMemo, useRef } from 'react'
import { useDeckFrame } from '../render/useDeckFrame'
import * as THREE from 'three'
import { audioBoost, type KindProps } from './common'
import { BACKDROP_RADIUS } from './Gradient'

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
uniform float uTime;
uniform float uFreq;
uniform float uWidth;
varying vec3 vDir;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash(i);
  float n100 = hash(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}

float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.07 + vec3(11.3, 7.1, 5.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 q = d * uFreq - vec3(0.0, 0.0, uTime);
  float t = smoothstep(0.5 - uWidth, 0.5 + uWidth, fbm(q));
  gl_FragColor = vec4(mix(uColorA, uColorB, t), 1.0);
}
`

export function NoiseField({ density, speed, scale, colors }: KindProps) {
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
          uTime: { value: 0 },
          uFreq: { value: 2.1 },
          uWidth: { value: 0.2 },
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
    // Secondary is the haze base; primary rides the noise peaks.
    a.set(secondary)
    b.set(primary)
  }, [material, primary, secondary])

  useEffect(() => {
    material.uniforms.uFreq.value = 1.2 + scale * 1.8
    material.uniforms.uWidth.value = THREE.MathUtils.lerp(0.38, 0.06, density)
  }, [material, density, scale])

  const phase = useRef(0)
  useDeckFrame((_, delta) => {
    phase.current += delta * (0.03 + speed * 0.15) * audioBoost(speed)
    material.uniforms.uTime.value = phase.current
  })

  return <mesh geometry={geometry} material={material} />
}
