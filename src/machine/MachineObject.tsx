// Machine renderer: v1's dramatic seed-driven tree (alien silhouettes — a
// stricter assembly grammar was tried and reverted, see generate.ts), rendered
// as Gantz-Graf dark chrome with edge wires, and convulsed on onsets by
// snapping parts between precomputed quantized pose mutations. Flattens the
// tree to world space so scatter throws each part along its OWN escape vector.
// Core stays anchored as the center parts fly from.
import { useEffect, useMemo, useRef } from 'react'
import { useDeckFrame } from '../render/useDeckFrame'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  generateMachine,
  generateOrganism,
  type MachineConfig,
  type Pattern,
} from './generate'
import { createConvulsionClock, shouldConvulse, convulsePoses } from './convulsion'
import { flatten, type FlatPart } from './flatten'
import { createPanelTexture } from './panelTexture'
import { createRng, range } from '../lib/random'
import { audioFrame } from '../audio/frame'
import { BAND_COUNT, HIGH_BAND } from '../audio/bands'
import { MAX_TRACKED } from '../control/params'
import { useDeck } from '../render/DeckContext'
import { useSyncExternalStore } from 'react'
import type { Palette } from '../visuals/types'

// --- Part geometries -------------------------------------------------------
// bolt: revolved rivet profile (head + shaft).
const BOLT_GEO = new THREE.LatheGeometry(
  [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.16, 0.0),
    new THREE.Vector2(0.16, 0.04),
    new THREE.Vector2(0.1, 0.04),
    new THREE.Vector2(0.1, 0.16),
    new THREE.Vector2(0.0, 0.16),
  ],
  12,
)
// cable: arcing tube (a wire/loop primitive).
const CABLE_GEO = new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.4, 0),
    new THREE.Vector3(0.35, -0.1, 0.15),
    new THREE.Vector3(0.3, 0.35, -0.15),
    new THREE.Vector3(-0.1, 0.45, 0.1),
    new THREE.Vector3(-0.4, 0.2, 0),
  ]),
  18,
  0.045,
  8,
  false,
)
// vent: parallel fins merged into a grille.
const VENT_GEO = (() => {
  const fins: THREE.BufferGeometry[] = []
  for (let i = 0; i < 6; i++) {
    const f = new THREE.BoxGeometry(0.6, 0.03, 0.18)
    f.translate(0, (i - 2.5) * 0.07, 0)
    fins.push(f)
  }
  return mergeGeometries(fins)!
})()
// stalk / tendril: organic tubes along a Catmull-Rom curve (no straight lines).
const STALK_GEO = new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.5, 0),
    new THREE.Vector3(0.1, -0.2, 0.05),
    new THREE.Vector3(-0.08, 0.1, -0.05),
    new THREE.Vector3(0.05, 0.4, 0.03),
    new THREE.Vector3(0, 0.5, 0),
  ]),
  24,
  0.06,
  12,
  false,
)
const TENDRIL_GEO = new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.6, 0),
    new THREE.Vector3(0.15, -0.3, 0.1),
    new THREE.Vector3(-0.15, 0, -0.1),
    new THREE.Vector3(0.2, 0.3, 0.05),
    new THREE.Vector3(-0.1, 0.55, -0.08),
    new THREE.Vector3(0.05, 0.7, 0),
  ]),
  32,
  0.04,
  12,
  false,
)
const GEOMETRIES: Record<string, THREE.BufferGeometry> = {
  core: new THREE.BoxGeometry(1, 1, 1),
  box: new THREE.BoxGeometry(1, 1, 1),
  pipe: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  fin: new THREE.BoxGeometry(1, 0.6, 0.05),
  antenna: new THREE.ConeGeometry(0.3, 1, 6),
  ring: new THREE.TorusGeometry(0.5, 0.08, 20, 48), // smoothed (higher segments)
  greeble: new THREE.BoxGeometry(0.3, 0.3, 0.3),
  spike: new THREE.ConeGeometry(0.16, 1, 4), // sharp 4-sided pyramid thorn
  bolt: BOLT_GEO,
  cable: CABLE_GEO,
  vent: VENT_GEO,
  strut: new THREE.BoxGeometry(1, 1, 1),
  // organism: all smooth, high-segment geometry (no crystalline facets).
  nucleus: new THREE.IcosahedronGeometry(1.0, 4),
  blob: new THREE.IcosahedronGeometry(0.7, 3),
  bulb: new THREE.SphereGeometry(0.35, 24, 18),
  stalk: STALK_GEO,
  tendril: TENDRIL_GEO,
}

// Palette-driven colors: the machine surface tints its chrome by the scene
// palette (metalness 1 means the color mostly tints the reflection, so dark
// tints read as dark chrome). Fresh Color clones per call — a shared scratch
// instance would be re-mutated by later JSX before React commits earlier ones.
const _white = new THREE.Color('#ffffff')
const _main = new THREE.Color()
const _accent = new THREE.Color()
const _emit = new THREE.Color()

function materialProps(type: string, pattern: Pattern, palette: Palette) {
  if (pattern === 'organism') {
    // Fluid metal / liquid mercury: high-polish chrome, fully smooth. The
    // palette lightens toward white — mercury reads bright by nature.
    const accent = ORGANISM_ACCENT_TYPES.has(type)
    _main.set(palette.main).lerp(_white, 0.6)
    _accent.set(palette.accent).lerp(_white, 0.45)
    _emit.set(palette.emission)
    return {
      color: (accent ? _accent : _main).clone(),
      metalness: 1.0,
      roughness: accent ? 0.3 : 0.12,
      emissive: _emit.clone(),
      flatShading: false,
      transparent: false,
      opacity: 1,
      envMapIntensity: 0.7,
    }
  }
  const accent = ACCENT_TYPES.has(type)
  _main.set(palette.main)
  _accent.set(palette.accent)
  _emit.set(palette.emission)
  return {
    color: (accent ? _accent : _main).clone(),
    metalness: 1.0,
    roughness: accent ? 0.32 : 0.2,
    emissive: _emit.clone(),
    flatShading: !SMOOTH_TYPES.has(type),
    transparent: false,
    opacity: 1,
    envMapIntensity: 1.0,
  }
}
// Rounded parts render smooth-shaded (no flatShading); the rest stays faceted.
// Organism types are all smooth.
const SMOOTH_TYPES = new Set([
  'ring', 'cable', 'bolt',
  'nucleus', 'blob', 'bulb', 'stalk', 'tendril',
])
// Old accent family (pipes/rings/thorns/etc) maps onto the darker chrome tint.
const ACCENT_TYPES = new Set(['pipe', 'ring', 'greeble', 'antenna', 'spike', 'bolt', 'cable'])
const ORGANISM_ACCENT_TYPES = new Set(['stalk', 'tendril'])
// HUD tracking prefers distinctive silhouettes so the brackets frame something
// recognizable rather than a filler greeble.
const TRACK_PREFERRED = new Set(['antenna', 'ring', 'spike', 'nucleus', 'bulb'])


/** Only wire-carrying meshes need their faces pushed back (z-fight with the
 *  edge overlay); offsetting every machine material would be a silent global
 *  depth bias for no benefit. */
const WIRE_HOST_PROPS = {
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
} as const
// Wire overlay material is owned per deck instance (its opacity is animated
// every frame); no toneMapped flag: AGX runs as a postprocessing effect, so
// the material-level flag is a no-op here.
// Lazy per-type edge geometries. Only faceted types get overlays: EdgesGeometry
// at a 30° threshold yields nothing legible on smooth tubes/rings/lathes.
const EDGE_GEOS = new Map<string, THREE.EdgesGeometry>()
function edgesFor(type: string): THREE.EdgesGeometry {
  let g = EDGE_GEOS.get(type)
  if (!g) {
    g = new THREE.EdgesGeometry(GEOMETRIES[type], 30)
    EDGE_GEOS.set(type, g)
  }
  return g
}

/** Types whose edge overlay reads as structure (flat-shaded, hard corners). */
const WIRE_TYPES = new Set(['core', 'box', 'fin', 'vent', 'strut'])
/** How many of the largest faceted parts carry wires. */
const WIRE_COUNT = 8

// Per-frame scratch for the full-matrix render path (see useFrame).
const _mat = new THREE.Matrix4()
const _punch = new THREE.Vector3()


/** Build a unique scatter profile per (copy, part) so every mesh — including
 *  across symmetry copies — moves independently. Root (core / nucleus) stays
 *  anchored as the center parts fly from. */
/** Per-(copy, part) scatter params — unique across the whole machine. */
interface Scatter {
  escape: THREE.Vector3
  sensitivity: number
  decay: number
  speed: number
  /** Temporal lag (frames) so parts react at staggered times, not in unison. */
  lag: number
}

/** History length for the per-part lagged audio reads (~0.47s at 60fps). */
const HIST = 28

function buildScatter(copies: number, flat: FlatPart[]): Scatter[] {
  const arr: Scatter[] = []
  for (let c = 0; c < copies; c++) {
    for (let p = 0; p < flat.length; p++) {
      // Both pattern roots stay anchored: machine 'core' and organism 'nucleus'.
      const isCore = flat[p].part.type === 'core' || flat[p].part.type === 'nucleus'
      const r = createRng((((c + 1) * 73856093) ^ (flat[p].part.id * 2654435761)) >>> 0)
      arr.push({
        escape: new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize(),
        sensitivity: isCore ? 0 : 0.6 + r() * 1.3,
        decay: 0.82 + r() * 0.14,
        speed: isCore ? 0 : 0.5 + r() * 1.5,
        lag: isCore ? 0 : Math.floor(r() * HIST),
      })
    }
  }
  return arr
}

export function MachineObject() {
  const deck = useDeck()
  // Structural values come from THIS deck (live store on A, snapshot on B);
  // the version is structural-only so AUTO modulation never regenerates.
  useSyncExternalStore(deck.onValuesChange, deck.valuesVersion, deck.valuesVersion)
  const values = deck.values()
  const config: MachineConfig = {
    seed: values['machine.seed'],
    pattern: values['machine.pattern'] > 0.5 ? 'organism' : 'machine',
    complexity: values['machine.complexity'],
    partCount: Math.round(values['machine.partCount']),
    symmetry: Math.round(values['machine.symmetry']),
    scaleSpread: values['machine.scaleSpread'],
  }

  const flat = useMemo(
    () => flatten(config.pattern === 'organism' ? generateOrganism(config) : generateMachine(config)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- regenerate only on structural value changes
    [config.pattern, config.seed, config.complexity, config.partCount, config.symmetry, config.scaleSpread],
  )

  // Symmetry copies with a slight per-copy break.
  const copies = useMemo(() => {
    const rng = createRng(Math.floor(config.seed * 7.3) + 1)
    return Array.from({ length: config.symmetry }, (_, i) => {
      const a = (i / config.symmetry) * Math.PI * 2
      const j = 0.06
      return {
        key: `${config.seed}-${i}`,
        rotation: [0, a + range(rng, -0.12, 0.12), range(rng, -0.08, 0.08)] as [number, number, number],
        position: [range(rng, -j, j), range(rng, -j, j), range(rng, -j, j)] as [number, number, number],
      }
    })
  }, [config.seed, config.symmetry])
  useSyncExternalStore(deck.onLookChange, () => deck.look().palette.main + deck.look().palette.emission, () => '')
  const palette = deck.look().palette
  const visible = values['machine.visible'] > 0.5
  // Hide the primary object without unmounting: mesh refs stay alive but the
  // tracking brackets must not keep framing an offstage object.
  useEffect(() => {
    if (!visible) deck.tracking.parts = []
  }, [visible, deck, flat])

  // Unique scatter profile per (copy, part) -> fully independent motion.
  const scatter = useMemo(() => buildScatter(copies.length, flat), [copies, flat])

  // Flat mesh/material ref store across all copies, animated by one useFrame.
  // Inline ref callbacks re-attach every render, so refs stay fresh without a
  // clearing effect (clearing would break reused meshes — see scaleSpread bug).
  const meshRefs = useRef<THREE.Mesh[]>([])
  const matRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([])
  // Root group ref: spun by machine.spinX/Y/Z so MIDI can tumble the object
  // in any direction (and AUTO drives these via LFO).
  const wireMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#9fc2d8',
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    [],
  )
  useEffect(() => () => wireMat.dispose(), [wireMat])
  // Wire tint follows the palette accent (slightly lightened so edges read).
  useEffect(() => {
    wireMat.color.set(palette.accent).lerp(_white, 0.55)
  }, [wireMat, palette])
  const rootRef = useRef<THREE.Group>(null!)
  // Per-mesh scatter envelopes. Recreated (zeroed) when the part set changes.
  const env = useMemo(() => new Float32Array(copies.length * flat.length), [copies, flat])

  // Convulsion state: per-(copy, part) active pose index, zeroed on regenerate.
  const poseCounts = useMemo(() => {
    const a = new Uint8Array(flat.length)
    for (let i = 0; i < flat.length; i++) a[i] = flat[i].poses.length
    return a
  }, [flat])
  const poseIdx = useMemo(() => new Uint8Array(copies.length * flat.length), [copies, flat])
  // Halve switch probability for parts with children: their subtree stays put
  // when they jump, and orphaning it every other beat read as noise.
  const poseDamp = useMemo(() => {
    const a = new Uint8Array(flat.length)
    for (let i = 0; i < flat.length; i++) a[i] = flat[i].part.children.length > 0 ? 1 : 0
    return a
  }, [flat])
  const prevPose = useMemo(() => new Uint8Array(flat.length), [flat])
  const convClock = useRef(createConvulsionClock())
  useEffect(() => {
    convClock.current = createConvulsionClock()
  }, [flat])

  // Wire overlays go on the N largest faceted parts (by world volume) — the
  // masses whose edges define the silhouette — not on tubes/thorns where an
  // edge overlay is noise. Deterministic: volume sort with index tiebreak.
  const wireSet = useMemo(() => {
    const picked = new Set<number>()
    if (config.pattern === 'machine') {
      flat
        .map((fp, i) => ({
          i,
          v: WIRE_TYPES.has(fp.part.type)
            ? Math.abs(fp.scale.x * fp.scale.y * fp.scale.z)
            : -1,
        }))
        .filter((e) => e.v > 0)
        .sort((a, b) => b.v - a.v || a.i - b.i)
        .slice(0, WIRE_COUNT)
        .forEach((e) => picked.add(e.i))
    }
    return picked
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mirror flat's structural deps
  }, [flat])

  // One unique engraved panel-line texture per part id. Regenerated WITH `flat`
  // (so R/seed/partCount/scaleSpread redraw the grooves), not read from a module
  // cache — part ids are plain 0..N indices, so a stale cache would keep serving
  // the previous generation's texture after a regenerate.
  const panelTextures = useMemo(() => {
    const m = new Map<number, THREE.Texture>()
    if (config.pattern === 'machine') {
      for (const fp of flat) {
        if (!m.has(fp.part.id)) m.set(fp.part.id, createPanelTexture(fp.part.id))
      }
    }
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mirror flat's structural deps
  }, [flat])

  // Dispose the PREVIOUS generation once the new Map is committed — never the
  // textures currently bound to materials (keeps GPU memory bounded).
  useEffect(() => {
    return () => {
      for (const t of panelTextures.values()) t.dispose()
    }
  }, [panelTextures])

  // Publish HUD tracking candidates: up to MAX_TRACKED copy-0 meshes (copy 0's
  // flat index equals its mesh index), chosen deterministically per structure.
  // Off-center parts are favored so brackets spread instead of piling on the
  // anchored core. Runs after render, so the inline ref callbacks are fresh.
  useEffect(() => {
    const rng = createRng((Math.floor(config.seed) * 2246822519 + flat.length) >>> 0)
    const scored = flat.map((fp, i) => ({
      i,
      score:
        (TRACK_PREFERRED.has(fp.part.type) ? 2 : 0) +
        (fp.pos.length() > 0.6 ? 1 : 0) +
        rng(),
    }))
    scored.sort((a, b) => b.score - a.score)
    deck.tracking.parts = scored.slice(0, MAX_TRACKED).flatMap(({ i }) => {
      const mesh = meshRefs.current[i]
      const fp = flat[i]
      return mesh
        ? [{ mesh, partId: fp.part.id, band: fp.part.reactivity.band, flatIndex: i, poseStamp: 0 }]
        : []
    })
    deck.tracking.generation++
    return () => {
      deck.tracking.parts = []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mirror flat's structural deps
  }, [flat])

  // Rolling history of audio features. Each part reads the value from `lag`
  // frames ago, so parts (and symmetry copies) react at staggered times.
  // Float32Array per entry, allocated once (no per-frame allocation).
  const hist = useRef(
    Array.from({ length: HIST }, () => ({ onset: 0, bands: new Float32Array(BAND_COUNT) })),
  )
  const writeIdx = useRef(0)

  useDeckFrame((state, delta) => {
    const reactivity = deck.read('machine.reactivity')

    if (config.pattern === 'machine') {
      // Convulsion: quantized instantaneous reconfiguration on onsets — the
      // Gantz-Graf motion signature. Scatter keeps easing on top of whichever
      // pose is active.
      const convulse = deck.read('machine.convulse')
      if (
        convulse > 0 &&
        shouldConvulse(convClock.current, state.clock.elapsedTime, audioFrame.onset)
      ) {
        for (let p = 0; p < flat.length; p++) prevPose[p] = poseIdx[p]
        const eventSeed = (Math.floor(config.seed) * 31 + convClock.current.count) >>> 0
        convulsePoses(poseIdx, poseCounts, copies.length, convulse * 0.5, eventSeed, poseDamp)
        // Stamp only the tracked parts whose copy-0 mesh actually switched —
        // HudLayer re-acquires those brackets and leaves the rest locked.
        for (const tp of deck.tracking.parts) {
          if (poseIdx[tp.flatIndex] !== prevPose[tp.flatIndex]) {
            tp.poseStamp = convClock.current.count
          }
        }
      }
      // Wire overlay: one shared material, band-lit so the edges pulse with
      // the highs and spike on onsets.
      const wires = deck.read('machine.wires')
      wireMat.opacity =
        wires * (0.22 + Math.min(0.78, audioFrame.bands[HIGH_BAND] * 0.9 + audioFrame.onsetEnv * 0.35))
      wireMat.visible = wires > 0.01
    }

    if (rootRef.current) {
      const d = Math.min(delta, 0.05) // clamp to avoid jumps on tab refocus
      // Tumble from the spin params (base + AUTO modulation).
      rootRef.current.rotation.x += deck.read('machine.spinX') * d
      rootRef.current.rotation.y += deck.read('machine.spinY') * d
      rootRef.current.rotation.z += deck.read('machine.spinZ') * d
      // Stretch glitch: violently elongate the whole machine vertically (V)
      // or horizontally (H). 0 = none, 1 = ~20x absurd stretch.
      const sV = deck.read('effects.stretchV')
      const sH = deck.read('effects.stretchH')
      rootRef.current.scale.set(1 + sH * 19, 1 + sV * 19, 1 + sH * 19)
      // Publish the tumble orientation so world-space effects (EMP beam) can
      // follow the machine's facing instead of being locked to world axes.
      deck.orientation.quaternion.copy(rootRef.current.quaternion)
    }

    // Record this frame's audio into the history ring buffer.
    const w = writeIdx.current
    const cur = hist.current[w]
    cur.onset = audioFrame.onsetEnv
    const cb = cur.bands
    const ab = audioFrame.bands
    for (let i = 0; i < BAND_COUNT; i++) cb[i] = ab[i]
    writeIdx.current = (w + 1) % HIST

    let idx = 0
    for (let c = 0; c < copies.length; c++) {
      for (let p = 0; p < flat.length; p++) {
        const fp = flat[p]
        const sc = scatter[idx]
        const m = meshRefs.current[idx]
        const mat = matRefs.current[idx]
        const ei = idx
        idx++
        if (!m || !sc) continue
        const r = fp.part.reactivity

        // Read this mesh's lagged audio snapshot -> staggered, independent timing.
        const snap = hist.current[(w - sc.lag + HIST) % HIST]
        const level = snap.bands[r.band]
        const onset = snap.onset

        // Independent per-mesh envelope: own band + own sensitivity/decay,
        // folded with its lagged onset transient.
        const target = Math.pow(level, 1.4) * sc.sensitivity
        let e = env[ei] ?? 0
        // Frame-rate independent decay (per-frame factor raised to delta*60).
        e = Math.max(e * Math.pow(sc.decay, delta * 60), target)
        e = Math.max(e, onset * sc.sensitivity * 0.7)
        env[ei] = e

        // Scatter along this mesh's own escape direction. Ease-out curve so
        // parts burst out fast then decelerate as they spread further (organic,
        // "slows as it opens") rather than moving at a constant rate.
        const en = e < 1 ? e : 1
        const eased = 1 - Math.pow(1 - en, 3)
        const off = eased * 1.1 * reactivity * sc.speed
        // Scatter offsets apply from whichever precomputed pose the convulsion
        // state has active (index 0 until the first event).
        const pp = fp.poses[poseIdx[ei]] ?? fp.poses[0]
        const punch = 1 + e * r.punch * 0.18 * reactivity
        // Fold punch + scatter into the full affine pose matrix; writing
        // position/quaternion/scale instead would drop the organism shear.
        _mat.copy(pp.matrix)
        _mat.scale(_punch.set(punch, punch, punch))
        _mat.elements[12] += sc.escape.x * off
        _mat.elements[13] += sc.escape.y * off
        _mat.elements[14] += sc.escape.z * off
        m.matrix.copy(_mat)
        m.matrixWorldNeedsUpdate = true
        if (mat) {
          mat.emissiveIntensity = e * r.flash * 0.5 * reactivity
        }
      }
    }
  })

  if (!visible) return null
  let idx = 0
  return (
    <group ref={rootRef}>
      {copies.map((c) => (
        <group key={c.key} position={c.position} rotation={c.rotation}>
          {flat.map((fp, fi) => {
            const i = idx++
            return (
              <mesh
                key={fp.part.id}
                ref={(m) => {
                  if (m) {
                    meshRefs.current[i] = m
                    // Full affine matrix drives the mesh (matrixAutoUpdate off
                    // so useFrame's matrix.copy is authoritative) — TRS props
                    // cannot express the organism shear. See WorldPose.matrix.
                    m.matrixAutoUpdate = false
                    m.matrix.copy(fp.matrix)
                    m.matrixWorldNeedsUpdate = true
                  }
                }}
                geometry={GEOMETRIES[fp.part.type]}
              >
                <meshStandardMaterial
                  ref={(m) => {
                    matRefs.current[i] = m
                  }}
                  {...materialProps(fp.part.type, config.pattern, palette)}
                  {...(wireSet.has(fi) ? WIRE_HOST_PROPS : {})}
                  // Machine parts: engraved panel-line albedo, varied per part
                  // (panelTextures is empty for organism -> map stays undefined).
                  map={panelTextures.get(fp.part.id)}
                  emissiveIntensity={0}
                />
                {/* Edge wires on the largest masses only — a child inherits the
                    mesh transform, so the overlay follows scatter/convulsions
                    with zero extra per-frame work. */}
                {wireSet.has(fi) && (
                  <lineSegments geometry={edgesFor(fp.part.type)} material={wireMat} />
                )}
              </mesh>
            )
          })}
        </group>
      ))}
    </group>
  )
}
