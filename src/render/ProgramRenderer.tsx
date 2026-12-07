// Program compositor: the single render owner (renderPriority 1 disables
// R3F's automatic screen render). A priority -1 hook pumps the transition
// state and marks which decks are live BEFORE any deck content animates;
// the priority-1 hook renders only the decks the mix needs (single deck at
// the fader endpoints — the idle cost matches the pre-two-deck app), warms
// deck B while a take is pending, and composites A/B + dip + blackout.
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useDisposeWhenReplaced } from '../lib/useDisposeWhenReplaced'
import { DeckPipeline } from './DeckPipeline'
import { DeckScene } from './DeckScene'
import { createLiveDeckRuntime, createSnapshotDeckRuntime } from './DeckContext'
import { msaaSamples } from './quality'
import { useQualityStore } from './qualityStore'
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

/** Transition clock. The quantized-take reservation starts transitions with
 *  performance.now(); pumping with R3F's clock (a different origin) made the
 *  first part of every quantized crossfade run at NEGATIVE mix. */
function nowSeconds(): number {
  return performance.now() / 1000
}

const disposePipeline = (pipeline: DeckPipeline) => pipeline.dispose()
const disposeComposite = (c: { geometry: THREE.BufferGeometry; material: THREE.Material }) => {
  c.geometry.dispose()
  c.material.dispose()
}

export function ProgramRenderer() {
  const gl = useThree((s) => s.gl)
  // R3F reports canvas resizes through `size` and DPR changes through
  // `viewport.dpr` (the ResolutionManager budgets it); both re-size the decks.
  const size = useThree((s) => s.size)
  const dpr = useThree((s) => s.viewport.dpr)
  const contextEpoch = useQualityStore((s) => s.contextEpoch)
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

  // Lifetime ONLY. Disposal used to live in the resize effect's cleanup, so
  // every window resize / fullscreen toggle disposed both pipelines and the
  // program went permanently black.
  useDisposeWhenReplaced(pipelineA, disposePipeline)
  useDisposeWhenReplaced(pipelineB, disposePipeline)
  useDisposeWhenReplaced(composite, disposeComposite)

  useEffect(() => {
    const buf = gl.getDrawingBufferSize(new THREE.Vector2())
    const samples = msaaSamples(buf.width * buf.height)
    pipelineA.resize(samples)
    pipelineB.resize(samples)
    const aspect = size.width / Math.max(1, size.height)
    cameraA.aspect = aspect
    cameraB.aspect = aspect
    cameraA.updateProjectionMatrix()
    cameraB.updateProjectionMatrix()
    useQualityStore.setState({ renderSize: [buf.width, buf.height], samples })
  }, [gl, size, dpr, contextEpoch, pipelineA, pipelineB, cameraA, cameraB])

  // GPU context lifecycle: three already preventDefault()s the loss so the
  // browser may restore; we surface it and let GPU-side caches rebuild.
  useEffect(() => {
    const canvas = gl.domElement
    const lost = () => useQualityStore.setState({ contextLost: true })
    const restored = () => useQualityStore.setState((s) => ({ contextLost: false, contextEpoch: s.contextEpoch + 1 }))
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
    }
  }, [gl])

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

  // Frame start: advance the transition, then decide which decks are live
  // so every priority-0 deck callback this frame sees the right flag.
  useFrame(() => {
    usePerformanceStore.getState().pump(nowSeconds())
    // Re-read: pump() replaces the state object, and a stale `output` left
    // deck B inactive on the first frame of a fade while the composite
    // already mixed in its (bar-old) warm-up texture.
    const performance = usePerformanceStore.getState()
    const out = performance.output
    const warming = performance.loading && !performance.ready
    deckA.active.value = true
    deckB.active.value = out.mix > 0.001 || out.dip > 0.001 || warming
  }, -1)

  useFrame((state, delta) => {
    const performance = usePerformanceStore.getState()
    const out = performance.output
    const warming = performance.loading && !performance.ready
    const dt = Math.min(delta, 0.05)

    pipelineA.render(deckA, dt, state.clock.elapsedTime)
    if (deckB.active.value) {
      pipelineB.render(deckB, dt, state.clock.elapsedTime)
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
