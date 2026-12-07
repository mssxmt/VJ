// Primary-object renderer. The selected pattern's grammar (generate.ts /
// patternGenerators.ts) builds a seeded part tree; flatten() resolves it to
// object-space matrices and convulsion poses; this component draws it as
// Gantz-Graf dark chrome with edge wires, convulses it on onsets (snapping
// parts between precomputed legal poses), scatters parts along their own
// escape vectors, and spins gyro ring groups.
//
// Rendering is INSTANCED: one InstancedMesh per (part type x wired) group and
// one instanced LineSegments per wired type. Per-part meshes + materials +
// panel textures (the previous scheme) cost ~1 draw call per part per
// symmetry copy per deck — 960 draws for a 120-part x8 object — and a texture
// upload per part on every regenerate; that was the dominant frame cost.
// Per-instance emissive and panel-atlas cell ride on instanced attributes.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import * as THREE from 'three'
import { useDeckFrame } from '../render/useDeckFrame'
import { useDeck } from '../render/DeckContext'
import type { MachineConfig } from './generate'
import { generatePattern } from './patternGenerators'
import { patternFromValue, type PatternId } from './patterns'
import { createConvulsionClock, shouldConvulse, convulsePoses } from './convulsion'
import { flatten, type FlatPart } from './flatten'
import {
  PART_GEOMETRIES,
  PATTERN_STYLES,
  edgesFor,
  type MaterialSpec,
  type RenderedPartType,
} from './partStyles'
import { PANEL_INSET, getPanelAtlas, panelVariant } from './panelTexture'
import { createRng, range } from '../lib/random'
import { audioFrame } from '../audio/frame'
import { BAND_COUNT, HIGH_BAND } from '../audio/bands'
import { MAX_TRACKED } from '../control/params'
import type { Palette } from '../visuals/types'

// --- instanced shader patches ------------------------------------------------

const PART_VERTEX_HEAD = /* glsl */ `
attribute float instEmissive;
attribute float instPanel;
varying float vInstEmissive;
`
const CELL_SPAN = (0.25 - 2 * PANEL_INSET).toFixed(6)
const CELL_INSET = PANEL_INSET.toFixed(6)
const PART_UV = /* glsl */ `#include <uv_vertex>
#ifdef USE_MAP
  {
    float cell = mod(instPanel, 16.0);
    float flip = floor(instPanel / 16.0);
    vec2 p = vMapUv;
    if (mod(flip, 2.0) > 0.5) p.x = 1.0 - p.x;
    if (flip > 1.5) p.y = 1.0 - p.y;
    vMapUv = vec2(mod(cell, 4.0), floor(cell / 4.0)) * 0.25 + ${CELL_INSET} + clamp(p, 0.0, 1.0) * ${CELL_SPAN};
  }
#endif
  vInstEmissive = instEmissive;`

function patchPartMaterial(m: THREE.MeshStandardMaterial): void {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = PART_VERTEX_HEAD + shader.vertexShader.replace('#include <uv_vertex>', PART_UV)
    shader.fragmentShader =
      'varying float vInstEmissive;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vInstEmissive;',
      )
  }
  m.customProgramCacheKey = () => 'vj-part-instanced'
}

/** Lines cannot be an InstancedMesh, so wires use an InstancedBufferGeometry
 *  whose per-instance matrix shares the host group's instanceMatrix array. */
function patchWireMaterial(m: THREE.LineBasicMaterial): void {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute mat4 wireMatrix;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n  transformed = (wireMatrix * vec4(transformed, 1.0)).xyz;',
      )
  }
  m.customProgramCacheKey = () => 'vj-wire-instanced'
}

// --- palette ------------------------------------------------------------------

const _white = new THREE.Color('#ffffff')

function tint(m: THREE.MeshStandardMaterial, spec: MaterialSpec, palette: Palette): void {
  m.color.set(spec.tone === 'accent' ? palette.accent : palette.main).lerp(_white, spec.lighten)
  m.emissive.set(palette.emission)
}

/** Only wire-carrying groups push their faces back (z-fight with the edge
 *  overlay); a depth bias on every material would be silent global drift. */
const WIRE_HOST_PROPS = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 } as const

// --- structure ----------------------------------------------------------------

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

/** Per-(copy, part) scatter profile. Parts move independently unless their
 *  grammar put them in a cohort (rigid block: one shared profile per copy).
 *  Grammar escape vectors set the direction; anchored parts never move. */
function buildScatter(copies: number, flat: FlatPart[]): Scatter[] {
  const arr: Scatter[] = []
  for (let c = 0; c < copies; c++) {
    for (let p = 0; p < flat.length; p++) {
      const part = flat[p].part
      const still = part.anchored === true
      const key = part.cohort === undefined ? part.id : 100000 + part.cohort
      const r = createRng((((c + 1) * 73856093) ^ (key * 2654435761)) >>> 0)
      const random = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize()
      arr.push({
        escape: part.escape ? new THREE.Vector3(...part.escape) : random,
        sensitivity: still ? 0 : 0.6 + r() * 1.3,
        decay: 0.82 + r() * 0.14,
        speed: still ? 0 : 0.5 + r() * 1.5,
        lag: still ? 0 : Math.floor(r() * HIST),
      })
    }
  }
  return arr
}

/** Copy transforms in the object's root frame (see PatternStyle.copyMode). */
function buildCopies(seed: number, symmetry: number, mode: 'radial' | 'ring', flat: FlatPart[]): THREE.Matrix4[] {
  const rng = createRng(Math.floor(seed * 7.3) + 1)
  let extent = 0.5
  for (const fp of flat) extent = Math.max(extent, Math.hypot(fp.pos.x, fp.pos.z))
  // Neighbouring copies on the ring sit ~2.2 extents apart (chord length) so
  // columns stand side by side instead of fusing.
  const ringR = symmetry > 1 ? Math.max(1.8, (extent * 1.1) / Math.sin(Math.PI / symmetry)) : 0
  return Array.from({ length: symmetry }, (_, i) => {
    const a = (i / symmetry) * Math.PI * 2
    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    if (mode === 'ring') {
      q.setFromEuler(new THREE.Euler(0, -a + range(rng, -0.12, 0.12), 0))
      p.set(Math.cos(a) * ringR, range(rng, -0.1, 0.1), Math.sin(a) * ringR)
    } else {
      const j = 0.06
      q.setFromEuler(new THREE.Euler(0, a + range(rng, -0.12, 0.12), range(rng, -0.08, 0.08)))
      p.set(range(rng, -j, j), range(rng, -j, j), range(rng, -j, j))
    }
    return new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1))
  })
}

interface PartGroup {
  type: RenderedPartType
  spec: MaterialSpec
  /** Flat indices drawn by this group; instance slot = copy * parts.length + j. */
  parts: number[]
  mesh: THREE.InstancedMesh
  material: THREE.MeshStandardMaterial
  emissive: THREE.InstancedBufferAttribute
  wires: { lines: THREE.LineSegments; matrix: THREE.InstancedBufferAttribute } | null
}

interface Layout {
  groups: PartGroup[]
  /** flat index -> group index (-1: anchors, never drawn). */
  groupOf: Int16Array
  /** flat index -> slot within its group (copy 0). */
  slotOf: Int32Array
  wireMat: THREE.LineBasicMaterial
}

function buildLayout(
  flat: FlatPart[],
  copies: number,
  pattern: PatternId,
  palette: Palette,
): Layout {
  const style = PATTERN_STYLES[pattern]
  // Wires on the N largest wire-type parts (by world volume): the masses
  // whose edges define the silhouette. Hash tiebreak keeps equal-sized parts
  // (voxels) from wiring only one corner of the object.
  const wired = new Set<number>()
  flat
    .map((fp, i) => ({
      i,
      v: style.wireTypes.has(fp.part.type) ? Math.abs(fp.scale.x * fp.scale.y * fp.scale.z) : -1,
      h: (fp.part.id * 2654435761) >>> 0,
    }))
    .filter((e) => e.v > 0)
    .sort((a, b) => b.v - a.v || a.h - b.h)
    .slice(0, style.wireCount)
    .forEach((e) => wired.add(e.i))

  const wireMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false })
  wireMat.color.set(palette.accent).lerp(_white, 0.55)
  patchWireMaterial(wireMat)

  const byKey = new Map<string, { type: RenderedPartType; wired: boolean; parts: number[] }>()
  const groupOf = new Int16Array(flat.length).fill(-1)
  const slotOf = new Int32Array(flat.length)
  flat.forEach((fp, i) => {
    if (fp.part.type === 'anchor') return
    const type = fp.part.type as RenderedPartType
    const key = `${type}|${wired.has(i) ? 1 : 0}`
    let entry = byKey.get(key)
    if (!entry) {
      entry = { type, wired: wired.has(i), parts: [] }
      byKey.set(key, entry)
    }
    slotOf[i] = entry.parts.length
    entry.parts.push(i)
  })

  const groups: PartGroup[] = []
  for (const entry of byKey.values()) {
    const count = entry.parts.length * copies
    const spec = style.material(entry.type)
    // Own geometry per group: instanced attributes live on the geometry, and
    // sharing base attributes across disposable geometries would let one
    // group's dispose delete GL buffers another VAO still points at.
    const geometry = PART_GEOMETRIES[entry.type].clone()
    const emissive = new THREE.InstancedBufferAttribute(new Float32Array(count), 1)
    emissive.setUsage(THREE.DynamicDrawUsage)
    const panel = new Float32Array(count)
    for (let c = 0; c < copies; c++) {
      entry.parts.forEach((p, j) => {
        panel[c * entry.parts.length + j] = panelVariant(flat[p].part.id)
      })
    }
    geometry.setAttribute('instEmissive', emissive)
    geometry.setAttribute('instPanel', new THREE.InstancedBufferAttribute(panel, 1))
    const material = new THREE.MeshStandardMaterial({
      metalness: 1,
      roughness: spec.roughness,
      flatShading: spec.flatShading,
      envMapIntensity: spec.envMapIntensity,
      map: spec.panels ? getPanelAtlas() : null,
      emissiveIntensity: 1,
      ...(entry.wired ? WIRE_HOST_PROPS : {}),
    })
    tint(material, spec, palette)
    patchPartMaterial(material)
    const mesh = new THREE.InstancedMesh(geometry, material, count)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    // Instances move every frame; a stale cached bounding sphere would cull
    // scattered parts.
    mesh.frustumCulled = false

    let wires: PartGroup['wires'] = null
    if (entry.wired) {
      const geo = new THREE.InstancedBufferGeometry()
      geo.setAttribute('position', edgesFor(entry.type).getAttribute('position'))
      const matrix = new THREE.InstancedBufferAttribute(mesh.instanceMatrix.array as Float32Array, 16)
      matrix.setUsage(THREE.DynamicDrawUsage)
      geo.setAttribute('wireMatrix', matrix)
      geo.instanceCount = count
      const lines = new THREE.LineSegments(geo, wireMat)
      lines.frustumCulled = false
      wires = { lines, matrix }
    }
    groups.push({ type: entry.type, spec, parts: entry.parts, mesh, material, emissive, wires })
  }
  return { groups, groupOf: fillGroupOf(groupOf, groups), slotOf, wireMat }
}

function fillGroupOf(groupOf: Int16Array, groups: PartGroup[]): Int16Array {
  groups.forEach((g, gi) => {
    for (const p of g.parts) groupOf[p] = gi
  })
  return groupOf
}

function disposeLayout(layout: Layout): void {
  for (const g of layout.groups) {
    g.mesh.geometry.dispose()
    g.material.dispose()
    g.mesh.dispose()
    if (g.wires) {
      // The wire geometry borrows the module-shared edges position attribute.
      // three's geometry dispose deletes the GL buffer of EVERY attribute it
      // holds, which would pull it out from under the other deck's wires.
      const geo = g.wires.lines.geometry
      geo.deleteAttribute('position')
      geo.dispose()
    }
  }
  layout.wireMat.dispose()
}

/** Dispose a memoized resource once it is replaced or unmounted. A plain
 *  effect cleanup is wrong under StrictMode: React replays effects (cleanup,
 *  then re-run) on the SAME memoized value, and the wires' borrowed-attribute
 *  teardown in disposeLayout is not recoverable the way three's lazy
 *  re-upload makes a disposed geometry/material recoverable. */
function useDisposeWhenReplaced<T>(value: T, dispose: (value: T) => void): void {
  const live = useRef<T | null>(null)
  useEffect(() => {
    live.current = value
    return () => {
      live.current = null
      queueMicrotask(() => {
        if (live.current !== value) dispose(value)
      })
    }
  }, [value, dispose])
}

// Per-frame scratch.
const _local = new THREE.Matrix4()
const _world = new THREE.Matrix4()
const _punch = new THREE.Vector3()

export function MachineObject() {
  const deck = useDeck()
  // Structural values come from THIS deck (live store on A, snapshot on B);
  // the version is structural-only so AUTO modulation never regenerates.
  useSyncExternalStore(deck.onValuesChange, deck.valuesVersion, deck.valuesVersion)
  const values = deck.values()
  const config: MachineConfig = {
    seed: values['machine.seed'],
    pattern: patternFromValue(values['machine.pattern']),
    complexity: values['machine.complexity'],
    partCount: Math.round(values['machine.partCount']),
    symmetry: Math.round(values['machine.symmetry']),
    scaleSpread: values['machine.scaleSpread'],
  }
  const style = PATTERN_STYLES[config.pattern]

  const flat = useMemo(
    () => flatten(generatePattern(config)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- regenerate only on structural value changes
    [config.pattern, config.seed, config.complexity, config.partCount, config.scaleSpread],
  )
  const copies = useMemo(
    () => buildCopies(config.seed, config.symmetry, style.copyMode, flat),
    [config.seed, config.symmetry, style.copyMode, flat],
  )

  useSyncExternalStore(deck.onLookChange, () => {
    const p = deck.look().palette
    return p.main + p.accent + p.emission
  }, () => '')
  const palette = deck.look().palette
  const paletteRef = useRef(palette)
  paletteRef.current = palette
  const visible = values['machine.visible'] > 0.5

  const layout = useMemo(
    () => buildLayout(flat, copies.length, config.pattern, paletteRef.current),
    [flat, copies.length, config.pattern],
  )
  useDisposeWhenReplaced(layout, disposeLayout)
  useEffect(() => {
    for (const g of layout.groups) tint(g.material, g.spec, palette)
    layout.wireMat.color.set(palette.accent).lerp(_white, 0.55)
  }, [layout, palette])

  const scatter = useMemo(() => buildScatter(copies.length, flat), [copies.length, flat])
  // A cohort listens to ONE band (its first member's) so the block's
  // envelope — hence its offset — is identical for every member.
  const envBand = useMemo(() => {
    const first = new Map<number, number>()
    return Uint8Array.from(flat, (fp) => {
      const { cohort, reactivity } = fp.part
      if (cohort === undefined) return reactivity.band
      if (!first.has(cohort)) first.set(cohort, reactivity.band)
      return first.get(cohort)!
    })
  }, [flat])
  // Per-instance scatter envelopes; recreated (zeroed) when the part set changes.
  const env = useMemo(() => new Float32Array(copies.length * flat.length), [copies.length, flat])

  // Convulsion state: per-(copy, part) active pose index, zeroed on regenerate.
  const poseCounts = useMemo(() => {
    const a = new Uint8Array(flat.length)
    for (let i = 0; i < flat.length; i++) a[i] = flat[i].poses.length
    return a
  }, [flat])
  const poseIdx = useMemo(() => new Uint8Array(copies.length * flat.length), [copies.length, flat])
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

  // Spin groups (gyro rings + their riders): one accumulated angle per group,
  // advanced by the group's band so rings audibly speed up with their band.
  const spin = useMemo(() => {
    const groups: { axis: THREE.Vector3; rate: number; band: number; matrix: THREE.Matrix4 }[] = []
    const of = new Int16Array(flat.length).fill(-1)
    flat.forEach((fp, i) => {
      const s = fp.part.spin
      if (!s) return
      if (!groups[s.group]) {
        groups[s.group] = {
          axis: new THREE.Vector3(...s.axis),
          rate: s.rate,
          band: fp.part.reactivity.band,
          matrix: new THREE.Matrix4(),
        }
      }
      of[i] = s.group
    })
    return { groups, of, angle: new Float32Array(groups.length) }
  }, [flat])

  // HUD tracking proxies: MAX_TRACKED plain Object3Ds under the root group,
  // fed the tracked instances' matrices each frame — instancing has no
  // per-part Object3D for HudLayer to project.
  const rootRef = useRef<THREE.Group>(null!)
  const proxies = useMemo(
    () =>
      Array.from({ length: MAX_TRACKED }, () => {
        const o = new THREE.Object3D()
        o.matrixAutoUpdate = false
        return o
      }),
    [],
  )
  useEffect(() => {
    const root = rootRef.current
    root.add(...proxies)
    return () => {
      root.remove(...proxies)
    }
  }, [proxies])
  const proxyOf = useMemo(() => new Int16Array(flat.length).fill(-1), [flat])

  // Publish HUD tracking candidates, chosen deterministically per structure.
  // Off-center parts are favoured so brackets spread instead of piling on the
  // anchored core.
  useEffect(() => {
    proxyOf.fill(-1)
    if (!visible) {
      deck.tracking.parts = []
      return
    }
    const rng = createRng((Math.floor(config.seed) * 2246822519 + flat.length) >>> 0)
    const scored = flat
      .map((fp, i) => ({
        i,
        score:
          fp.part.type === 'anchor'
            ? -1
            : (style.trackPreferred.has(fp.part.type) ? 2 : 0) + (fp.pos.length() > 0.6 ? 1 : 0) + rng(),
      }))
      .filter((s) => s.score >= 0)
    scored.sort((a, b) => b.score - a.score)
    deck.tracking.parts = scored.slice(0, MAX_TRACKED).map(({ i }, k) => {
      proxyOf[i] = k
      const object = proxies[k]
      object.matrix.multiplyMatrices(copies[0], flat[i].matrix)
      object.matrixWorldNeedsUpdate = true
      const part = flat[i].part
      return { object, partId: part.id, band: part.reactivity.band, flatIndex: i, poseStamp: 0 }
    })
    deck.tracking.generation++
    return () => {
      deck.tracking.parts = []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mirror flat's structural deps
  }, [flat, copies, visible])

  // Rolling history of audio features. Each part reads the value from `lag`
  // frames ago, so parts (and symmetry copies) react at staggered times.
  const hist = useRef(
    Array.from({ length: HIST }, () => ({ onset: 0, bands: new Float32Array(BAND_COUNT) })),
  )
  const writeIdx = useRef(0)

  useDeckFrame((state, delta) => {
    const root = rootRef.current
    if (!root || !visible) return
    const reactivity = deck.read('machine.reactivity')
    const d = Math.min(delta, 0.05) // clamp to avoid jumps on tab refocus

    // Convulsion: quantized instantaneous reconfiguration on onsets — the
    // Gantz-Graf motion signature. Scatter keeps easing on top of whichever
    // pose is active. Pose-less patterns (organism) simply never switch.
    const convulse = deck.read('machine.convulse')
    if (convulse > 0 && shouldConvulse(convClock.current, state.clock.elapsedTime, audioFrame.onset)) {
      for (let p = 0; p < flat.length; p++) prevPose[p] = poseIdx[p]
      const eventSeed = (Math.floor(config.seed) * 31 + convClock.current.count) >>> 0
      convulsePoses(poseIdx, poseCounts, copies.length, convulse * 0.5, eventSeed, poseDamp)
      // Stamp only the tracked parts whose copy-0 instance actually switched —
      // HudLayer re-acquires those brackets and leaves the rest locked.
      for (const tp of deck.tracking.parts) {
        if (poseIdx[tp.flatIndex] !== prevPose[tp.flatIndex]) tp.poseStamp = convClock.current.count
      }
    }
    // Wire overlay: one material, band-lit so edges pulse with the highs and
    // spike on onsets.
    const wires = deck.read('machine.wires')
    layout.wireMat.opacity =
      wires * (0.22 + Math.min(0.78, audioFrame.bands[HIGH_BAND] * 0.9 + audioFrame.onsetEnv * 0.35))
    layout.wireMat.visible = wires > 0.01

    // Tumble from the spin params (base + AUTO modulation).
    root.rotation.x += deck.read('machine.spinX') * d
    root.rotation.y += deck.read('machine.spinY') * d
    root.rotation.z += deck.read('machine.spinZ') * d
    // Stretch glitch: violently elongate the whole object vertically (V) or
    // horizontally (H). 0 = none, 1 = ~20x absurd stretch.
    const sV = deck.read('effects.stretchV')
    const sH = deck.read('effects.stretchH')
    root.scale.set(1 + sH * 19, 1 + sV * 19, 1 + sH * 19)
    // Publish the tumble orientation so world-space effects (EMP beam) can
    // follow the object's facing instead of being locked to world axes.
    deck.orientation.quaternion.copy(root.quaternion)

    const gain = 0.4 + 0.6 * Math.min(2, reactivity)
    const scatterScale = 1.1 * reactivity * style.scatter
    for (let g = 0; g < spin.groups.length; g++) {
      const sg = spin.groups[g]
      if (!sg) continue
      // Wrapped: a float32 angle grows past 65536 rad within a long set and
      // its step size then shows as jitter on fast rings.
      spin.angle[g] = (spin.angle[g] + sg.rate * (0.35 + 1.6 * audioFrame.bands[sg.band]) * gain * d) % (Math.PI * 2)
      sg.matrix.makeRotationAxis(sg.axis, spin.angle[g])
    }

    // Record this frame's audio into the history ring buffer.
    const w = writeIdx.current
    const cur = hist.current[w]
    cur.onset = audioFrame.onsetEnv
    for (let i = 0; i < BAND_COUNT; i++) cur.bands[i] = audioFrame.bands[i]
    writeIdx.current = (w + 1) % HIST

    const { groups, groupOf, slotOf } = layout
    for (let c = 0; c < copies.length; c++) {
      const copyMat = copies[c]
      for (let p = 0; p < flat.length; p++) {
        const gi = groupOf[p]
        if (gi < 0) continue
        const ei = c * flat.length + p
        const sc = scatter[ei]
        const fp = flat[p]
        const r = fp.part.reactivity

        // This instance's lagged audio snapshot -> staggered, independent timing.
        const snap = hist.current[(w - sc.lag + HIST) % HIST]
        const target = Math.pow(snap.bands[envBand[p]], 1.4) * sc.sensitivity
        // Frame-rate independent decay (per-frame factor raised to delta*60).
        let e = Math.max(env[ei] * Math.pow(sc.decay, delta * 60), target)
        e = Math.max(e, snap.onset * sc.sensitivity * 0.7)
        env[ei] = e

        // Scatter along the escape vector with an ease-out curve: parts burst
        // out fast then decelerate as they spread ("slows as it opens").
        const en = e < 1 ? e : 1
        const off = (1 - Math.pow(1 - en, 3)) * scatterScale * sc.speed
        const pose = fp.poses[poseIdx[ei]] ?? fp.poses[0]
        const punch = 1 + e * r.punch * 0.18 * reactivity
        // Full affine pose matrix (organism shear survives), punched in the
        // part's own frame, offset in the object frame, then orbited by its
        // spin group and placed by its symmetry copy.
        _local.copy(pose.matrix).scale(_punch.set(punch, punch, punch))
        _local.elements[12] += sc.escape.x * off
        _local.elements[13] += sc.escape.y * off
        _local.elements[14] += sc.escape.z * off
        const sg = spin.of[p]
        if (sg >= 0) _local.premultiply(spin.groups[sg].matrix)
        _world.multiplyMatrices(copyMat, _local)

        const group = groups[gi]
        const slot = c * group.parts.length + slotOf[p]
        _world.toArray(group.mesh.instanceMatrix.array, slot * 16)
        group.emissive.array[slot] = e * r.flash * 0.5 * reactivity
        if (c === 0 && proxyOf[p] >= 0) {
          const proxy = proxies[proxyOf[p]]
          proxy.matrix.copy(_world)
          proxy.matrixWorldNeedsUpdate = true
        }
      }
    }
    for (const g of groups) {
      g.mesh.instanceMatrix.needsUpdate = true
      g.emissive.needsUpdate = true
      if (g.wires) g.wires.matrix.needsUpdate = true
    }
  })

  return (
    <group ref={rootRef} visible={visible}>
      {layout.groups.map((g) => (
        <primitive key={g.mesh.uuid} object={g.mesh} />
      ))}
      {layout.groups.map((g) => g.wires && <primitive key={g.wires.lines.uuid} object={g.wires.lines} />)}
    </group>
  )
}
