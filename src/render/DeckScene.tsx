// One deck's scene content, rendered into its own THREE.Scene via an R3F
// portal. Everything inside reads through this deck's DeckContext provider,
// so the same components serve the live deck (A) and the snapshot deck (B).
import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from '@react-three/fiber'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { useThree } from '@react-three/fiber'
import { audioFrame } from '../audio/frame'
import { createRng } from '../lib/random'
import { MachineObject } from '../machine/MachineObject'
import { KickBurst } from '../machine/KickBurst'
import { EmpBeam } from '../machine/EmpBeam'
import { Punch } from '../effects/Punch'
import { HudLayer } from '../hud/HudLayer'
import { Background } from '../backgrounds/Background'
import { BACKGROUND_KINDS } from '../backgrounds/types'
import { Primitives } from '../visuals/Primitives'
import { Swarm } from '../visuals/Swarm'
import { Ribbons } from '../visuals/Ribbons'
import { DeckContext, type DeckRuntime, type LookSnapshot } from './DeckContext'
import { useDeck } from './DeckContext'
import { useDeckFrame } from './useDeckFrame'
import { useQualityStore } from './qualityStore'

const LAYER_COMPONENTS = { primitives: Primitives, swarm: Swarm, ribbons: Ribbons } as const

function lookKey(look: LookSnapshot): string {
  return `${look.palette.main}|${look.lighting.keyIntensity}|${look.bgColors[0]}|${look.bgAssetId ?? ''}|${look.layers.map((l) => `${l.id}:${l.kind}`).join(',')}`
}

function DeckBackground() {
  const deck = useDeck()
  useSyncExternalStore(deck.onLookChange, () => lookKey(deck.look()), () => '')
  const look = deck.look()
  // Full range: clamping at 5 silently turned every image/video background
  // (kinds 6/7) into the starfield.
  const kind = BACKGROUND_KINDS[Math.min(BACKGROUND_KINDS.length - 1, Math.max(0, Math.round(deck.read('background.kind'))))]
  const params = {
    density: deck.read('background.density'),
    speed: deck.read('background.speed'),
    depth: deck.read('background.depth'),
    scale: deck.read('background.scale'),
  }
  return <Background kind={kind} params={params} colors={look.bgColors} assetId={look.bgAssetId} />
}

function DeckLights() {
  const deck = useDeck()
  useSyncExternalStore(deck.onLookChange, () => lookKey(deck.look()), () => '')
  const lighting = deck.look().lighting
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

function DeckSecondaryLayers() {
  const deck = useDeck()
  useSyncExternalStore(deck.onLookChange, () => lookKey(deck.look()), () => '')
  const look = deck.look()
  return (
    <>
      {look.layers.map((layer) => {
        if (!layer.enabled) return null
        const Family = LAYER_COMPONENTS[layer.kind]
        return (
          <group key={layer.id} position={layer.position} rotation={layer.rotation} scale={layer.scale}>
            <Family seed={layer.seed} params={layer.params} palette={look.palette} material={layer.material} reactivity={1} />
          </group>
        )
      })}
    </>
  )
}

/** Reflection environment per deck scene. The PMREM is expensive — the
 *  texture is generated once and shared; intensity follows the deck's look. */
let sharedEnvTexture: THREE.Texture | null = null
let envRefcount = 0

function DeckEnvironment({ scene }: { scene: THREE.Scene }) {
  const gl = useThree((s) => s.gl)
  const deck = useDeck()
  // A restored GPU context has lost the PMREM render target's contents —
  // rebuilding on the epoch brings the chrome reflections back.
  const contextEpoch = useQualityStore((s) => s.contextEpoch)
  useSyncExternalStore(deck.onLookChange, () => lookKey(deck.look()), () => '')
  useEffect(() => {
    // Dark chrome is unreadable without something to reflect. RoomEnvironment
    // ships inside three (no network fetch, unlike drei's HDRI presets).
    const pmrem = new THREE.PMREMGenerator(gl)
    if (!sharedEnvTexture) {
      const room = new RoomEnvironment()
      const rt = pmrem.fromScene(room, 0.04)
      room.dispose()
      sharedEnvTexture = rt.texture
    }
    envRefcount++
    const apply = () => {
      scene.environment = sharedEnvTexture
      scene.environmentIntensity = deck.look().lighting.envIntensity
    }
    apply()
    const unsubscribe = deck.onLookChange(apply)
    return () => {
      unsubscribe()
      envRefcount--
      scene.environment = null
      if (envRefcount === 0 && sharedEnvTexture) {
        sharedEnvTexture.dispose()
        sharedEnvTexture = null
        pmrem.dispose()
      }
    }
  }, [gl, scene, deck, contextEpoch])
  return null
}

/** Per-deck camera: deck A keeps interactive OrbitControls; deck B is a pure
 *  param-driven orbit (its snapshot camera params, no input handling). */
function DeckCameraRig({ camera, interactive }: { camera: THREE.PerspectiveCamera; interactive: boolean }) {
  const deck = useDeck()
  const controls = useRef<OrbitControlsImpl>(null!)
  const lastCut = useRef(0)
  const baseRadius = useRef(11)
  const theta = useRef(Math.random() * Math.PI * 2)
  const sceneEpoch = useSyncExternalStore(deck.onSceneEpoch, deck.sceneEpoch, deck.sceneEpoch)
  const rng = useMemo(() => createRng(12345), [])
  const didReanchor = useRef(-1)
  const lastDelta = useRef(1 / 60)

  useDeckFrame((state, delta) => {
    lastDelta.current = Math.min(0.05, delta)
    if (didReanchor.current !== sceneEpoch) {
      didReanchor.current = sceneEpoch
      baseRadius.current = deck.read('camera.distance')
      lastCut.current = state.clock.elapsedTime
    }
    const auto = deck.read('auto.master') > 0.5 && deck.read('auto.camera') > 0.5
    const baseDist = deck.read('camera.distance')
    const t = state.clock.elapsedTime
    const p = deck.punch.value * deck.read('punch.strength')

    if (interactive && controls.current) {
      const c = controls.current
      // A camera born at the origin has a zero orbit radius — OrbitControls
      // cannot recover from that (it orbits AT the target). Seed a valid
      // spherical position once; controls own it afterwards.
      if (camera.position.lengthSq() < 1e-6) {
        camera.position.setFromSphericalCoords(deck.read('camera.distance'), 1.05, 0.6)
        camera.lookAt(0, 0, 0)
      }
      c.autoRotate = true
      c.autoRotateSpeed = deck.read('camera.orbitSpeed') * 10
      if (auto && audioFrame.onset && t - lastCut.current > 0.35) {
        lastCut.current = t
        baseRadius.current = baseDist * (0.7 + rng() * 0.6)
        const cutTheta = rng() * Math.PI * 2
        const phi = 0.3 + rng() * 1.2
        camera.position.setFromSphericalCoords(baseRadius.current, phi, cutTheta)
        camera.lookAt(0, 0, 0)
      } else if (!auto) {
        baseRadius.current = baseDist
      }
    } else {
      // Snapshot deck: plain spherical orbit matching autoRotate's feel.
      theta.current -= deck.read('camera.orbitSpeed') * 10 * Math.min(0.05, lastDelta.current)
      if (auto && audioFrame.onset && t - lastCut.current > 0.35) {
        lastCut.current = t
        baseRadius.current = baseDist * (0.7 + rng() * 0.6)
      } else if (!auto) {
        baseRadius.current = baseDist
      }
      camera.position.setFromSphericalCoords(baseRadius.current, 1.05, theta.current)
      camera.lookAt(0, 0, 0)
    }

    camera.fov = deck.read('camera.fov') + p * 55
    camera.updateProjectionMatrix()
    if (controls.current) controls.current.update()

    const targetRadius = baseRadius.current * (1 - p * 0.9)
    const r = camera.position.length()
    if (r > 1e-6) camera.position.multiplyScalar(targetRadius / r)

    const shake = deck.read('camera.shake') * audioFrame.onsetEnv * 0.15
    camera.position.x += (rng() - 0.5) * shake
    camera.position.y += (rng() - 0.5) * shake
  })

  return interactive ? <OrbitControls ref={controls} camera={camera} enableDamping /> : null
}

/** Portal a full deck scene graph into `scene`. */
export function DeckScene({
  scene,
  camera,
  deck,
  interactive,
}: {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  deck: DeckRuntime
  interactive: boolean
}) {
  // The deck camera is injected into the portal state: without it every
  // `state.camera` inside the deck (HUD projection, AZ/EL + distance
  // readouts, media backdrop fit) read R3F's static root camera.
  return createPortal(
    <DeckContextProvider deck={deck}>
      <DeckEnvironment scene={scene} />
      <DeckBackground />
      <DeckLights />
      <MachineObject />
      <DeckSecondaryLayers />
      <KickBurst />
      <EmpBeam />
      <Punch />
      <DeckCameraRig camera={camera} interactive={interactive} />
      <HudLayer />
    </DeckContextProvider>,
    scene,
    { camera },
  )
}

function DeckContextProvider({ deck, children }: { deck: DeckRuntime; children: ReactNode }) {
  return <DeckContext.Provider value={deck}>{children}</DeckContext.Provider>
}
