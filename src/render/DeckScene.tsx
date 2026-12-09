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
import { Halo } from '../visuals/Halo'
import { Spectrum } from '../visuals/Spectrum'
import { Terrain } from '../visuals/Terrain'
import { Conduits } from '../visuals/Conduits'
import type { SecondaryLayerKind } from '../visuals/registry'
import type { LayerVisualProps } from '../visuals/types'
import { DeckContext, type DeckRuntime, type LookSnapshot } from './DeckContext'
import { useDeck } from './DeckContext'
import { useDeckFrame } from './useDeckFrame'
import { useQualityStore } from './qualityStore'
import { ORBIT_RATE, cameraModeFromValue, cameraPose } from '../camera/modes'

const LAYER_COMPONENTS: Record<SecondaryLayerKind, (props: LayerVisualProps) => ReactNode> = {
  primitives: Primitives, swarm: Swarm, ribbons: Ribbons, rings: Halo, spectrum: Spectrum, terrain: Terrain,
  conduits: Conduits,
}

// A hashed key (palette.main, keyIntensity, layer ids…) missed every other
// field: roles of one world share all of those, so their layer params, key
// colour and second background colour never reached the picture.
function useDeckLook(deck: DeckRuntime): LookSnapshot {
  return useSyncExternalStore(deck.onLookChange, deck.look, deck.look)
}

function DeckBackground() {
  const deck = useDeck()
  const look = useDeckLook(deck)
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
  const lighting = useDeckLook(useDeck()).lighting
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
  const look = useDeckLook(useDeck())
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
let sharedEnvTarget: THREE.WebGLRenderTarget | null = null
let envRefcount = 0

function DeckEnvironment({ scene }: { scene: THREE.Scene }) {
  const gl = useThree((s) => s.gl)
  const deck = useDeck()
  // A restored GPU context has lost the PMREM render target's contents —
  // rebuilding on the epoch brings the chrome reflections back.
  const contextEpoch = useQualityStore((s) => s.contextEpoch)
  useEffect(() => {
    // Dark chrome is unreadable without something to reflect. RoomEnvironment
    // ships inside three (no network fetch, unlike drei's HDRI presets).
    if (!sharedEnvTarget) {
      // The generator's own ping-pong target and blur material are only
      // needed while generating; keeping them (or disposing another deck's
      // unused generator instead) leaked ~15 MB per context restore.
      const pmrem = new THREE.PMREMGenerator(gl)
      const room = new RoomEnvironment()
      sharedEnvTarget = pmrem.fromScene(room, 0.04)
      room.dispose()
      pmrem.dispose()
    }
    envRefcount++
    const target = sharedEnvTarget
    const apply = () => {
      scene.environment = target.texture
      scene.environmentIntensity = deck.look().lighting.envIntensity
    }
    apply()
    const unsubscribe = deck.onLookChange(apply)
    return () => {
      unsubscribe()
      envRefcount--
      scene.environment = null
      if (envRefcount === 0 && sharedEnvTarget) {
        sharedEnvTarget.dispose()
        sharedEnvTarget = null
      }
    }
  }, [gl, scene, deck, contextEpoch])
  return null
}

/** Per-deck camera. camera.mode picks the framing (camera/modes.ts). Deck A
 *  in Orbit mode keeps interactive OrbitControls; every other mode, and deck
 *  B always, is driven programmatically from the deck's params. */
function DeckCameraRig({ camera, interactive }: { camera: THREE.PerspectiveCamera; interactive: boolean }) {
  const deck = useDeck()
  const controls = useRef<OrbitControlsImpl>(null!)
  const lastCut = useRef(0)
  const baseRadius = useRef(11)
  const theta = useRef(Math.random() * Math.PI * 2)
  const sceneEpoch = useSyncExternalStore(deck.onSceneEpoch, deck.sceneEpoch, deck.sceneEpoch)
  const rng = useMemo(() => createRng(12345), [])
  const didReanchor = useRef(-1)
  const target = useMemo(() => new THREE.Vector3(), [])
  const spherical = useMemo(() => new THREE.Spherical(), [])
  const offset = useMemo(() => new THREE.Vector3(), [])

  useDeckFrame((state, delta) => {
    const dt = Math.min(0.05, delta)
    const t = state.clock.elapsedTime
    const pose = cameraPose(cameraModeFromValue(deck.read('camera.mode')), t, deck.read('camera.height'))
    const c = interactive ? controls.current : null
    const handheld = c !== null && deck.read('camera.mode') < 0.5
    if (didReanchor.current !== sceneEpoch) {
      didReanchor.current = sceneEpoch
      baseRadius.current = deck.read('camera.distance')
      lastCut.current = t
      if (handheld && camera.position.lengthSq() > 1e-6) {
        // A scene switch re-frames the elevation; the performer's azimuth stays.
        spherical.setFromVector3(camera.position)
        camera.position.setFromSphericalCoords(spherical.radius, pose.phi, spherical.theta)
        camera.lookAt(0, 0, 0)
      }
    }
    const auto = deck.read('auto.master') > 0.5 && deck.read('auto.camera') > 0.5
    const baseDist = deck.read('camera.distance')
    const p = deck.punch.value * deck.read('punch.strength')
    const cut = auto && audioFrame.onset && t - lastCut.current > 0.35
    if (cut) {
      lastCut.current = t
      baseRadius.current = baseDist * (0.7 + rng() * 0.6)
    } else if (!auto) {
      baseRadius.current = baseDist
    }

    // One azimuth rate for every mode and both decks, per second of dt.
    // OrbitControls' autoRotate is not used: it advances per update() call,
    // and drei already calls update() every frame while the controls are
    // enabled — a second call here spun deck A at 2x (4x on 120 Hz).
    const spin = deck.read('camera.orbitSpeed') * ORBIT_RATE * pose.thetaRate * dt
    if (c) {
      c.enabled = handheld
      c.autoRotate = false
    }
    if (handheld) {
      // A camera born at the origin has a zero orbit radius — OrbitControls
      // cannot recover from that (it orbits AT the target). Seed a valid
      // spherical position once; controls own it afterwards.
      if (camera.position.lengthSq() < 1e-6) {
        camera.position.setFromSphericalCoords(baseDist, pose.phi, 0.6)
      }
      if (cut) camera.position.setFromSphericalCoords(baseRadius.current, 0.3 + rng() * 1.2, rng() * Math.PI * 2)
      // The performer's drag/damping already landed in drei's update (priority
      // -1); add the orbit and the radius on top of where that left the camera.
      spherical.setFromVector3(offset.copy(camera.position).sub(c.target))
      spherical.theta -= spin
      spherical.radius = baseRadius.current * (1 - p * 0.9)
      camera.position.setFromSpherical(spherical).add(c.target)
      camera.lookAt(c.target)
      // Keep the programmatic azimuth in step so leaving Orbit does not jump.
      theta.current = spherical.theta
    } else {
      // OrbitControls.update() would re-aim at the origin on top of this
      // pose, so drei skips it while the controls are disabled.
      theta.current -= spin
      if (cut) theta.current += (rng() < 0.5 ? -1 : 1) * (0.6 + rng() * 1.2)
      target.set(pose.target[0], pose.target[1], pose.target[2])
      camera.position
        .setFromSphericalCoords(baseRadius.current * pose.radiusScale * (1 - p * 0.9), pose.phi, theta.current)
        .add(target)
      camera.lookAt(target)
    }

    camera.fov = deck.read('camera.fov') + p * 55
    camera.updateProjectionMatrix()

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
