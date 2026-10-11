import { useEffect, useMemo } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { MachineObject } from './machine/MachineObject'
import { KickBurst } from './machine/KickBurst'
import { EmpBeam } from './machine/EmpBeam'
import { Punch } from './effects/Punch'
import { Effects } from './effects/Effects'
import { CameraRig } from './camera/CameraRig'
import { HudLayer } from './hud/HudLayer'
import { AutoPilot } from './control/auto'
import { effectiveValue } from './control/store'
import { DeckContext, createDeckRuntime, useDeck } from './render/DeckContext'
import { Panel } from './ui/Panel'
import { audioEngine } from './audio/engine'
import { transport } from './control/transport'
import { useSceneStore } from './scenes/store'
import { useLookStore } from './scenes/look'
import { BACKGROUND_KINDS } from './backgrounds/types'
import { Background } from './backgrounds/Background'
import { Primitives } from './visuals/Primitives'
import { Swarm } from './visuals/Swarm'
import { Ribbons } from './visuals/Ribbons'

function AudioUpdater() {
  // Run audio analysis once per frame before consumers read audioFrame, then
  // advance the transport so quantized reservations fire on this frame's beat.
  useFrame((state) => {
    audioEngine.update(state.clock.elapsedTime)
    transport.update()
  })
  return null
}

function StudioEnv() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    // Dark chrome is unreadable without something to reflect. RoomEnvironment
    // ships inside three (no network fetch, unlike drei's HDRI presets).
    const pmrem = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const rt = pmrem.fromScene(room, 0.04)
    // The room's own geometries/materials are baked into the PMREM — free them
    // immediately instead of holding the whole helper scene alive.
    room.dispose()
    const prevIntensity = scene.environmentIntensity
    scene.environment = rt.texture
    scene.environmentIntensity = useLookStore.getState().lighting.envIntensity
    const unsubscribe = useLookStore.subscribe((look) => {
      scene.environmentIntensity = look.lighting.envIntensity
    })
    return () => {
      unsubscribe()
      scene.environment = null
      scene.environmentIntensity = prevIntensity
      rt.dispose()
      pmrem.dispose()
    }
  }, [gl, scene])
  return null
}

function SceneBackground() {
  const deck = useDeck()
  const bgColors = useLookStore((s) => s.bgColors)
  const kind = BACKGROUND_KINDS[Math.min(5, Math.max(0, Math.round(deck.read('background.kind'))))]
  const params = {
    density: deck.read('background.density'),
    speed: deck.read('background.speed'),
    depth: deck.read('background.depth'),
    scale: deck.read('background.scale'),
  }
  return <Background kind={kind} params={params} colors={bgColors} />
}

function SceneLights() {
  const lighting = useLookStore((s) => s.lighting)
  return (
    <>
      {/* Levels compensate for AGX tone mapping in the effect chain, which
          compresses roughly a stop harder than the previous untonemapped output. */}
      <ambientLight intensity={lighting.ambient} />
      <directionalLight position={[5, 10, 5]} intensity={lighting.keyIntensity} color={lighting.keyColor} />
      <pointLight position={[-5, -5, -5]} intensity={lighting.fillIntensity} color={lighting.fillColor} />
    </>
  )
}

const LAYER_COMPONENTS = { primitives: Primitives, swarm: Swarm, ribbons: Ribbons } as const

function SecondaryLayers() {
  const layers = useLookStore((s) => s.layers)
  const palette = useLookStore((s) => s.palette)
  return (
    <>
      {layers.map((layer) => {
        if (!layer.enabled) return null
        const Family = LAYER_COMPONENTS[layer.kind]
        return (
          <group key={layer.id} position={layer.position} rotation={layer.rotation} scale={layer.scale}>
            <Family seed={layer.seed} params={layer.params} palette={palette} material={layer.material} reactivity={1} />
          </group>
        )
      })}
    </>
  )
}

export default function App() {
  // (base + AUTO modulation). A future deck B will carry its own reader.
  const deck = useMemo(() => createDeckRuntime(effectiveValue), [])
  useEffect(() => {
    void useSceneStore.getState().initialize()
    const flush = () => { void useSceneStore.getState().flushRecovery() }
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const { dirty, busy } = useSceneStore.getState()
      if (dirty || busy) {
        event.preventDefault()
        event.returnValue = ''
      }
      flush()
    }
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush() }
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', beforeUnload)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', beforeUnload)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
  return (
    <>
      <Canvas camera={{ position: [0, 2, 8], fov: 50 }} gl={{ antialias: true }}>
        <DeckContext.Provider value={deck}>
          <SceneBackground />
          <SceneLights />
          <AudioUpdater />
          <StudioEnv />
          <MachineObject />
          <SecondaryLayers />
          <KickBurst />
          <EmpBeam />
          <Punch />
          <CameraRig />
          <AutoPilot />
          <Effects />
          {/* Last on purpose: its useFrame must see this frame's camera pose. */}
          <HudLayer />
        </DeckContext.Provider>
      </Canvas>
      <Panel />
    </>
  )
}
