// Program compositor: the single render owner (renderPriority 1 disables
// R3F's automatic screen render). Each frame it pumps the transition state,
// renders only the decks the mix actually needs (single deck at the fader
// endpoints — the idle cost matches the pre-P07 app), warms deck B while a
// take is pending, and composites A/B + dip + blackout to the screen.
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { DeckPipeline } from './DeckPipeline'
import { DeckScene } from './DeckScene'
import { createLiveDeckRuntime, createSnapshotDeckRuntime } from './DeckContext'
import { usePerformanceStore } from '../performance/store'
import type { SceneDocument } from '../scenes/types'

const COMPOSITE_SHADER = /* glsl */ `
uniform sampler2D mapA;
uniform sampler2D mapB;
uniform float mixAmount;
uniform float dipAmount;
uniform vec3 dipColor;
uniform float blackout;
varying vec2 vUv;
void main() {
  vec4 a = texture2D(mapA, vUv);
  vec4 b = texture2D(mapB, vUv);
  vec4 color = mix(a, b, mixAmount);
  color.rgb = mix(color.rgb, dipColor, dipAmount);
  color.rgb *= 1.0 - blackout;
  gl_FragColor = color;
}
`

const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

function snapshotRuntimeWithLoad(): ReturnType<typeof createSnapshotDeckRuntime> & { __load(scene: SceneDocument): void } {
  return createSnapshotDeckRuntime() as never
}

export function ProgramRenderer() {
  const gl = useThree((s) => s.gl)
  // R3F reports canvas resizes through `size`; without this subscription a
  // window resize / fullscreen toggle left the deck buffers and camera
  // aspects stale — the composite then stretched old-aspect frames into the
  // new canvas (the 'squashed picture' bug).
  const size = useThree((s) => s.size)
  const deckA = useMemo(() => createLiveDeckRuntime(), [])
  const deckB = useMemo(snapshotRuntimeWithLoad, [])
  const sceneA = useMemo(() => new THREE.Scene(), [])
  const sceneB = useMemo(() => new THREE.Scene(), [])
  const cameraA = useMemo(() => new THREE.PerspectiveCamera(50, 1, 0.1, 300), [])
  const cameraB = useMemo(() => new THREE.PerspectiveCamera(50, 1, 0.1, 300), [])
  const pipelineA = useMemo(() => new DeckPipeline(gl, sceneA, cameraA), [gl, sceneA, cameraA])
  const pipelineB = useMemo(() => new DeckPipeline(gl, sceneB, cameraB), [gl, sceneB, cameraB])
  const composite = useMemo(() => {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: COMPOSITE_SHADER,
      uniforms: {
        mapA: { value: null as THREE.Texture | null },
        mapB: { value: null as THREE.Texture | null },
        mixAmount: { value: 0 },
        dipAmount: { value: 0 },
        dipColor: { value: new THREE.Color('#000000') },
        blackout: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    })
    const geometry = new THREE.PlaneGeometry(2, 2)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    const camera = new THREE.Camera()
    const scene = new THREE.Scene()
    scene.add(mesh)
    return { scene, camera, material, geometry }
  }, [])

  useEffect(() => {
    const resize = () => {
      const buf = gl.getDrawingBufferSize(new THREE.Vector2())
      pipelineA.resize()
      pipelineB.resize()
      cameraA.aspect = buf.width / buf.height
      cameraB.aspect = buf.width / buf.height
      cameraA.updateProjectionMatrix()
      cameraB.updateProjectionMatrix()
    }
    resize()
    gl.domElement.addEventListener('webglcontextrestored', resize)
    return () => {
      gl.domElement.removeEventListener('webglcontextrestored', resize)
      pipelineA.dispose()
      pipelineB.dispose()
      composite.geometry.dispose()
      composite.material.dispose()
    }
    // `size` re-runs this on every window/fullscreen resize.
  }, [gl, size, pipelineA, pipelineB, cameraA, cameraB, composite])

  // Load deck B whenever the performance store arms a new take.
  useEffect(() => {
    const loadFromState = (state: { loadVersion: number; loadedScene: SceneDocument | null }) => {
      if (state.loadVersion === 0 || !state.loadedScene) return
      deckB.__load(state.loadedScene)
    }
    const unsubscribe = usePerformanceStore.subscribe(loadFromState)
    loadFromState(usePerformanceStore.getState())
    return unsubscribe
  }, [deckB])

  useFrame((state, delta) => {
    const performance = usePerformanceStore.getState()
    performance.pump(state.clock.elapsedTime)
    const out = performance.output
    const needsB = out.mix > 0.001 || out.dip > 0.001
    const warming = performance.loading && !performance.ready

    // Only the decks the mix needs — at the endpoints this is exactly one,
    // matching the pre-two-deck render cost.
    pipelineA.render(deckA, Math.min(delta, 0.05), state.clock.elapsedTime)
    if (needsB || warming) {
      pipelineB.render(deckB, Math.min(delta, 0.05), state.clock.elapsedTime)
      if (warming) performance.markReady()
    }

    const u = composite.material.uniforms
    u.mapA.value = pipelineA.texture
    u.mapB.value = pipelineB.texture
    u.mixAmount.value = out.mix
    u.dipAmount.value = out.dip
    u.blackout.value = out.blackout ? 1 : 0
    gl.setRenderTarget(null)
    gl.autoClear = false
    gl.clear()
    gl.render(composite.scene, composite.camera)
    gl.autoClear = true
  }, 1)

  return (
    <>
      <DeckScene scene={sceneA} camera={cameraA} deck={deckA} interactive />
      <DeckScene scene={sceneB} camera={cameraB} deck={deckB} interactive={false} />
    </>
  )
}
