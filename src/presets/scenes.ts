// The built-in scene presets: every worldview x 8 performance roles. Each
// role moves at least two axes beyond the world base (density, motion, FX,
// camera framing) so roles are never just seed changes. Shipped read-only;
// editing duplicates into a user scene.
import { WORLDS, type WorldDef } from './worlds'
import { createScene } from '../scenes/defaults'
import { SCENE_PARAMS } from '../control/params'
import { PATTERN_LABEL, PATTERNS } from '../machine/patterns'
import type { SceneDocument } from '../scenes/types'
import type { SecondaryLayer } from '../scenes/types'

export type RoleId = 'intro' | 'groove' | 'build' | 'drop' | 'break' | 'wide' | 'detail' | 'outro'

export const ROLES: readonly { id: RoleId; label: string }[] = [
  { id: 'intro', label: 'Intro' },
  { id: 'groove', label: 'Groove' },
  { id: 'build', label: 'Build' },
  { id: 'drop', label: 'Drop' },
  { id: 'break', label: 'Break' },
  { id: 'wide', label: 'Wide' },
  { id: 'detail', label: 'Detail' },
  { id: 'outro', label: 'Outro' },
]

/** Role modifiers: which param ids each role pushes, relative to defaults. */
const ROLE_MODS: Record<RoleId, (values: Record<string, number>, world: WorldDef) => void> = {
  intro: (v, world) => {
    v['machine.partCount'] = Math.max(6, Math.round(world.partCount * 0.35))
    v['machine.reactivity'] = 0.45
    v['effects.bloom'] = 0.35
    v['camera.distance'] = 17
    v['background.density'] = 0.25
    v['machine.convulse'] = 0.1
  },
  groove: (v) => {
    v['machine.reactivity'] = 1
    v['effects.bloom'] = 0.8
    v['camera.distance'] = 11
    v['background.speed'] = 0.5
  },
  build: (v) => {
    v['machine.partCount'] = Math.min(120, Math.round(v['machine.partCount'] * 1.4))
    v['machine.reactivity'] = 1.4
    v['machine.spinY'] = 0.18
    v['effects.bloom'] = 1.4
    v['camera.orbitSpeed'] = 0.3
    v['background.speed'] = 0.9
  },
  drop: (v) => {
    v['machine.partCount'] = Math.min(120, Math.round(v['machine.partCount'] * 1.6))
    v['machine.reactivity'] = 2
    v['machine.convulse'] = 0.95
    v['effects.bloom'] = 2.4
    v['effects.glitch'] = 0.55
    v['camera.shake'] = 0.65
    v['camera.orbitSpeed'] = 0.5
    v['background.speed'] = 1.5
  },
  break: (v) => {
    v['machine.reactivity'] = 0.6
    v['machine.spinY'] = -0.06
    v['effects.bloom'] = 0.5
    v['effects.grain'] = 0.4
    v['effects.scanline'] = 0.3
    v['camera.distance'] = 14
    v['camera.orbitSpeed'] = 0.05
    v['background.speed'] = 0.1
  },
  wide: (v) => {
    v['camera.distance'] = 24
    v['camera.fov'] = 70
    v['machine.partCount'] = Math.min(120, Math.round(v['machine.partCount'] * 1.2))
    v['background.scale'] = 1.8
  },
  detail: (v) => {
    v['camera.distance'] = 4.5
    v['camera.fov'] = 35
    v['machine.wires'] = 0.85
    v['machine.convulse'] = 0.8
    v['hud.targets'] = 7
  },
  outro: (v, world) => {
    v['machine.partCount'] = Math.max(6, Math.round(world.partCount * 0.25))
    v['machine.reactivity'] = 0.3
    v['effects.bloom'] = 0.25
    v['camera.distance'] = 21
    v['camera.orbitSpeed'] = 0.03
    v['background.speed'] = 0.08
    v['background.density'] = 0.2
  },
}

/** Deterministic preset ids: the world/role indices encode directly into a
 *  UUID shape (version/variant nibbles fixed) — no randomness, no collisions
 *  across the worlds x roles grid, and never a v4 crypto id. */
function presetId(worldIndex: number, roleIndex: number): string {
  const w = worldIndex.toString(16).padStart(7, '0')
  const r = roleIndex.toString(16).padStart(3, '0')
  return `${w}a-${r}b-4000-8000-00000000c0de`
}

const PRESET_SCENE_ID = /^[0-9a-f]{7}a-[0-9a-f]{3}b-4000-8000-00000000c0de$/

/** True for ids the preset builder produces — shipped or since retired.
 *  Scenes users add to the presets project carry random v4 ids instead. */
export function isPresetSceneId(id: string): boolean {
  return PRESET_SCENE_ID.test(id)
}

/** Library name: object first, so presets sort and search by object. */
function presetName(world: WorldDef, roleLabel: string): string {
  return `${PATTERN_LABEL[PATTERNS[world.pattern]!]} · ${world.name} · ${roleLabel}`
}

/** Pad face for a shipped preset: role first, then world. A pad fits ~8
 *  characters a line, the object name pushed both out, and the pad's meta
 *  line already shows the object code. null for user scenes, renamed copies
 *  and retired ids — those keep their own names. */
export function presetPadLabel(scene: Pick<SceneDocument, 'id' | 'name'>): string | null {
  if (!isPresetSceneId(scene.id)) return null
  const world = WORLDS[parseInt(scene.id.slice(0, 7), 16)]
  const role = ROLES[parseInt(scene.id.slice(9, 12), 16)]
  if (!world || !role || scene.name !== presetName(world, role.label)) return null
  return `${role.label} · ${world.name}`
}

/** Fixed-width like presetId: a variable-width hex field overflowed its UUID
 *  group at the 16th world. All roles of a world share it. */
export function presetLayerId(worldIndex: number): string {
  return `${worldIndex.toString(16).padStart(7, '0')}c-0000-4000-8000-00000000a1a0`
}

function worldLayer(world: WorldDef, role: RoleId, worldIndex: number): SecondaryLayer[] {
  if (!world.layer) return []
  const layer = world.layer
  const params = { ...layer.params }
  // Roles shape the secondary layer too — never just the primary object.
  if (role === 'intro' || role === 'outro') {
    if ('count' in params) params.count = Math.max(layer.kind === 'swarm' ? 100 : 4, Math.round(params.count * 0.35))
    if ('pulse' in params) params.pulse = 0.15
    if ('bars' in params) params.bars = Math.max(16, Math.round(params.bars * 0.5))
    if ('react' in params) params.react = 0.3
  }
  if (role === 'drop' || role === 'build') {
    if ('count' in params) params.count = Math.round(params.count * 1.3)
    if ('speed' in params) params.speed = Math.min(3, params.speed * 1.8)
  }
  if (role === 'break') {
    if ('speed' in params) params.speed = params.speed * 0.3
  }
  return [{
    id: presetLayerId(worldIndex),
    enabled: true,
    kind: layer.kind,
    seed: world.seed % 10000,
    params,
    position: layer.position,
    rotation: [0, 0, 0],
    scale: layer.scale,
    material: layer.material,
  }]
}

/** Build one preset scene (deterministic). */
export function buildPreset(worldIndex: number, roleIndex: number): SceneDocument {
  const world = WORLDS[worldIndex]!
  const role = ROLES[roleIndex]!.id
  const object = PATTERNS[world.pattern]!
  const scene = createScene(presetName(world, ROLES[roleIndex]!.label))
  const values: Record<string, number> = Object.fromEntries(SCENE_PARAMS.map((p) => [p.id, scene.values[p.id] ?? p.default]))
  values['machine.seed'] = world.seed
  values['machine.pattern'] = world.pattern
  values['machine.partCount'] = world.partCount
  values['machine.symmetry'] = world.symmetry
  values['camera.mode'] = world.camera
  values['camera.height'] = world.cameraHeight
  values['background.kind'] = world.backgroundKind
  ROLE_MODS[role](values, world)
  // Role tweaks can push structural ints past their step grid — normalize.
  values['machine.partCount'] = Math.max(4, Math.min(120, Math.round(values['machine.partCount'])))
  return {
    ...scene,
    id: presetId(worldIndex, roleIndex),
    tags: [object, world.id, role, 'preset'],
    values,
    layers: worldLayer(world, role, worldIndex),
    background: { colors: [...world.backgroundColors] as [string, string], assetId: null },
    palette: { ...world.palette },
    lighting: { ...world.lighting },
  }
}

export const PRESET_COUNT = WORLDS.length * ROLES.length

/** Every preset (worlds x roles), deterministic, listed object by object
 *  (PATTERNS order), then world index, then role. The order is display only:
 *  ids stay (world index, role), so worlds keep appending to WORLDS. */
export function buildAllPresets(): SceneDocument[] {
  const worlds = WORLDS.map((world, index) => ({ world, index }))
    .sort((a, b) => a.world.pattern - b.world.pattern || a.index - b.index)
  const out: SceneDocument[] = []
  for (const { index } of worlds) {
    for (let r = 0; r < ROLES.length; r++) out.push(buildPreset(index, r))
  }
  return out
}
