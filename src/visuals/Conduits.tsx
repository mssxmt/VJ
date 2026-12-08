// Plant piping — bundles of rigid pipes routed around the layer origin
// (conduitRoute.ts), with flanges at every joint, handwheel valves that turn
// a quarter on each onset, and light pulses that run the routes on the beat.
// Everything is instanced: straights, flanges and valve bodies share one
// cylinder mesh, elbows one mesh per bend ratio. Structural params rebuild the
// layout; per-frame work is O(valves + pulses × segments) and allocation-free.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useDeckFrame } from '../render/useDeckFrame'
import { audioFrame } from '../audio/frame'
import { createPresetMaterial } from './materials'
import { SECONDARY_LAYER_KINDS } from './registry'
import {
  VALVE_BODY_LENGTH, VALVE_BODY_RADIUS, layoutConduits, pointOnPath, straightReach,
  type ConduitLayout, type CylinderPlacement,
} from './conduitRoute'
import type { LayerVisualProps } from './types'

const DEFAULTS: Record<string, number> = Object.fromEntries(
  SECONDARY_LAYER_KINDS.conduits.params.map((d) => [d.id, d.default]),
)

/** In-flight pulses per pipe. A pipe with every slot in flight skips an
 *  onset instead of recycling a slot: recycling cut pulses off a quarter of
 *  the way along long routes, so the light never reached the far end. */
const PULSES_PER_PIPE = 6
/** Pulse travel in world units per second at speed = 1. */
const PULSE_RATE = 4
const PULSE_LENGTH = 0.6
/** Shortest sleeve half-length, in bores (the sleeve is then as long as the
 *  pipe is wide): around an elbow a straight sleeve only stays inside the
 *  bend's tube while it is about that short. */
const PULSE_MIN = 1
/** Additive light over chrome needs headroom above 1 to read as a pulse. */
const PULSE_GLOW = 1.8
/** Silence still shows the plant working, slower and dimmer. */
const IDLE_PERIOD = 2.6
const IDLE_LEVEL = 0.45
const VALVE_SNAP = 14 // 1/s: a quarter turn lands in ~0.2 s
const FLANGE_SHADE = 0.55
const BODY_SHADE = 0.8
const WHITE = new THREE.Color(1, 1, 1)

const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 14, 1)
const SLEEVE = new THREE.CylinderGeometry(1, 1, 1, 10, 1)
/** Handwheel in bores: stem up local +Y, rim + 4 spokes in the XZ plane. */
const WHEEL = (() => {
  const stem = new THREE.CylinderGeometry(0.35, 0.35, 3, 8).translate(0, 1.5, 0)
  const rim = new THREE.TorusGeometry(1.8, 0.28, 6, 20).rotateX(Math.PI / 2).translate(0, 3, 0)
  const spokes = [0, 1].map((k) => new THREE.BoxGeometry(3.6, 0.22, 0.32).rotateY((k * Math.PI) / 2).translate(0, 3, 0))
  const merged = mergeGeometries([stem, rim, ...spokes].map((g) => g.toNonIndexed()))!
  merged.computeVertexNormals()
  return merged
})()

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _spin = new THREE.Quaternion()
const _s = new THREE.Vector3()
const _p = new THREE.Vector3()
const _t = new THREE.Vector3()
const _c = new THREE.Color()
const _up = new THREE.Vector3(0, 1, 0)

function writeCylinders(mesh: THREE.InstancedMesh, pieces: CylinderPlacement[], from: number, shade: number): void {
  for (let i = 0; i < pieces.length; i++) {
    const c = pieces[i]
    _s.set(c.radius, c.length, c.radius)
    _m.compose(c.position, c.quaternion, _s)
    mesh.setMatrixAt(from + i, _m)
    mesh.setColorAt(from + i, _c.setScalar(shade))
  }
}

interface Pulse {
  pipe: number
  /** Distance travelled along the pipe; NaN = free slot. Integrated per
   *  frame rather than derived from launch time × current rate: with the
   *  latter, lowering Flow pulled finished pulses back onto their routes. */
  s: number
  /** Seconds before it starts moving (the launch ripple across runs). */
  wait: number
  level: number
}

export function Conduits({ seed, params, palette, material: preset, reactivity }: LayerVisualProps) {
  const runs = Math.round(params.runs ?? DEFAULTS.runs)
  const length = Math.round(params.length ?? DEFAULTS.length)
  const bundle = Math.round(params.bundle ?? DEFAULTS.bundle)
  const bore = params.bore ?? DEFAULTS.bore
  const spread = params.spread ?? DEFAULTS.spread
  const valveChance = params.valves ?? DEFAULTS.valves
  const pulse = params.pulse ?? DEFAULTS.pulse
  const speed = params.speed ?? DEFAULTS.speed

  const layout: ConduitLayout = useMemo(
    () => layoutConduits(seed, { runs, length, bundle, bore, spread, valves: valveChance }),
    [seed, runs, length, bundle, bore, spread, valveChance],
  )
  const elbowGroups = useMemo(() => {
    const groups = new Map<number, ConduitLayout['elbows']>()
    for (const e of layout.elbows) groups.set(e.ratio, [...(groups.get(e.ratio) ?? []), e])
    return [...groups.entries()].map(([ratio, elbows]) => ({
      geometry: new THREE.TorusGeometry(ratio, 1, 10, Math.max(6, Math.round(ratio * 3)), Math.PI / 2),
      elbows,
    }))
  }, [layout])
  useEffect(() => () => { for (const g of elbowGroups) g.geometry.dispose() }, [elbowGroups])

  const { main, accent, emission } = palette
  const surface = useMemo(() => createPresetMaterial(preset, { main, accent, emission }), [preset, main, accent, emission])
  // Additive: an opaque sleeve dimmed by the fade drew dark bands over the
  // chrome; a fading pulse must only add less light, never hide the pipe.
  const glow = useMemo(() => new THREE.MeshBasicMaterial({
    color: emission, toneMapped: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [emission])
  useEffect(() => () => { surface.dispose(); glow.dispose() }, [surface, glow])

  const pipeRef = useRef<THREE.InstancedMesh>(null!)
  const elbowRefs = useRef<(THREE.InstancedMesh | null)[]>([])
  const valveRef = useRef<THREE.InstancedMesh>(null!)
  const pulseRef = useRef<THREE.InstancedMesh>(null!)
  const bodies = useMemo(() => layout.valves.map((v) => {
    const line = layout.pipes[v.pipe].segments[v.segment]
    return {
      position: v.position,
      quaternion: new THREE.Quaternion().setFromUnitVectors(_up, line.kind === 'line' ? line.dir : _up),
      length: VALVE_BODY_LENGTH * layout.bore,
      radius: VALVE_BODY_RADIUS * layout.bore,
    }
  }), [layout])
  const pipeCount = layout.straights.length + layout.flanges.length + bodies.length
  const pulseCount = Math.max(1, layout.pipes.length * PULSES_PER_PIPE)
  const valveCount = Math.max(1, layout.valves.length)

  const motion = useMemo(() => ({
    pulses: Array.from({ length: layout.pipes.length * PULSES_PER_PIPE }, (_, i): Pulse => ({
      pipe: Math.floor(i / PULSES_PER_PIPE), s: Number.NaN, wait: 0, level: 0,
    })),
    lastOnset: audioFrame.onsetId,
    lastLaunch: -Infinity,
    angle: 0,
    target: 0,
    valveQuats: layout.valves.map((v) => new THREE.Quaternion().setFromUnitVectors(_up, v.axis)),
  }), [layout])

  useLayoutEffect(() => {
    const pipes = pipeRef.current
    pipes.count = pipeCount
    writeCylinders(pipes, layout.straights, 0, 1)
    writeCylinders(pipes, layout.flanges, layout.straights.length, FLANGE_SHADE)
    writeCylinders(pipes, bodies, layout.straights.length + layout.flanges.length, BODY_SHADE)
    pipes.instanceMatrix.needsUpdate = true
    if (pipes.instanceColor) pipes.instanceColor.needsUpdate = true
    elbowGroups.forEach((group, g) => {
      const mesh = elbowRefs.current[g]
      if (!mesh) return
      group.elbows.forEach((e, i) => {
        _s.setScalar(layout.bore)
        mesh.setMatrixAt(i, _m.compose(e.center, e.quaternion, _s))
        // Every mesh on the shared material carries instance colours: a mix
        // of meshes with and without them recompiles the program per draw.
        mesh.setColorAt(i, WHITE)
      })
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    })
    const valves = valveRef.current
    valves.count = layout.valves.length
    layout.valves.forEach((v, i) => {
      _s.setScalar(layout.bore)
      valves.setMatrixAt(i, _m.compose(v.position, motion.valveQuats[i], _s))
    })
    for (let i = 0; i < valveCount; i++) valves.setColorAt(i, WHITE)
    valves.instanceMatrix.needsUpdate = true
    if (valves.instanceColor) valves.instanceColor.needsUpdate = true
    const sleeves = pulseRef.current
    _m.makeScale(0, 0, 0)
    for (let i = 0; i < pulseCount; i++) sleeves.setMatrixAt(i, _m)
    sleeves.instanceMatrix.needsUpdate = true
  }, [layout, elbowGroups, motion, bodies, pipeCount, valveCount, pulseCount])

  useDeckFrame((state, delta) => {
    const t = state.clock.elapsedTime
    const dt = Math.min(delta, 0.05)
    const resp = Math.min(1, reactivity)

    // Valves: a quarter turn per onset, snapping in rather than drifting.
    if (audioFrame.onsetId !== motion.lastOnset) motion.target += Math.PI / 2
    const step = (motion.target - motion.angle) * Math.min(1, dt * VALVE_SNAP)
    if (Math.abs(motion.target - motion.angle) > 1e-4 && layout.valves.length > 0) {
      motion.angle += step
      const valves = valveRef.current
      _spin.setFromAxisAngle(_up, motion.angle)
      _s.setScalar(layout.bore)
      for (let i = 0; i < layout.valves.length; i++) {
        _q.copy(motion.valveQuats[i]).multiply(_spin)
        valves.setMatrixAt(i, _m.compose(layout.valves[i].position, _q, _s))
      }
      valves.instanceMatrix.needsUpdate = true
    }

    // Pulses: each pipe launches one per onset (idle cadence in silence)
    // into a free slot.
    const onset = audioFrame.onsetId !== motion.lastOnset
    motion.lastOnset = audioFrame.onsetId
    const idle = audioFrame.rms < 0.01 && t - motion.lastLaunch > IDLE_PERIOD
    const rate = PULSE_RATE * (0.35 + speed)
    if (pulse > 0 && (onset || idle)) {
      const level = onset ? 1 : IDLE_LEVEL
      for (let pipe = 0; pipe < layout.pipes.length; pipe++) {
        const path = layout.pipes[pipe]
        for (let k = 0; k < PULSES_PER_PIPE; k++) {
          const slot = motion.pulses[pipe * PULSES_PER_PIPE + k]
          if (!Number.isNaN(slot.s)) continue
          // Runs launch in a short ripple, not all on one frame.
          slot.s = 0
          slot.wait = path.run * 0.04
          slot.level = level
          break
        }
      }
      motion.lastLaunch = t
    }
    const sleeves = pulseRef.current
    const gain = PULSE_GLOW * pulse * (0.4 + 0.6 * resp) * (1 + audioFrame.onsetEnv * 0.8)
    for (let i = 0; i < motion.pulses.length; i++) {
      const p = motion.pulses[i]
      const path = layout.pipes[p.pipe]
      if (p.wait > 0) p.wait -= dt
      else if (!Number.isNaN(p.s)) p.s += rate * dt
      if (p.s > path.length) p.s = Number.NaN
      if (Number.isNaN(p.s) || p.wait > 0 || gain <= 0) {
        sleeves.setMatrixAt(i, _m.makeScale(0, 0, 0))
        continue
      }
      pointOnPath(path, p.s, _p, _t)
      _q.setFromUnitVectors(_up, _t)
      // Shrinks into elbows and the open ends instead of cutting across them.
      const reach = Math.min(PULSE_LENGTH / 2, Math.max(PULSE_MIN * layout.bore, straightReach(path, p.s)))
      _s.set(layout.bore * 1.35, 2 * reach, layout.bore * 1.35)
      sleeves.setMatrixAt(i, _m.compose(_p, _q, _s))
      // Fades toward the end of its route.
      sleeves.setColorAt(i, _c.setScalar(p.level * gain * (1 - 0.6 * (p.s / path.length))))
    }
    sleeves.instanceMatrix.needsUpdate = true
    if (sleeves.instanceColor) sleeves.instanceColor.needsUpdate = true
  })

  return (
    <group>
      {/* Materials go in as props, not args: a new material in args rebuilds
          the mesh with identity matrices, and the static pipes are written
          only when the layout changes. */}
      <instancedMesh key={`p${pipeCount}`} ref={pipeRef} args={[CYLINDER, undefined, Math.max(1, pipeCount)]} material={surface} frustumCulled={false} />
      {elbowGroups.map((group, g) => (
        <instancedMesh
          key={`e${group.elbows.length}-${g}`}
          ref={(m) => { elbowRefs.current[g] = m }}
          args={[group.geometry, undefined, group.elbows.length]}
          material={surface}
          frustumCulled={false}
        />
      ))}
      <instancedMesh key={`v${valveCount}`} ref={valveRef} args={[WHEEL, undefined, valveCount]} material={surface} frustumCulled={false} />
      <instancedMesh key={`s${pulseCount}`} ref={pulseRef} args={[SLEEVE, undefined, pulseCount]} material={glow} frustumCulled={false} />
    </group>
  )
}
