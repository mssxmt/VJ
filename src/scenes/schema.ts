import { PARAMS, SCENE_PARAMS } from '../control/params'

const PARAMS_BY_ID = new Map(PARAMS.map((param) => [param.id, param]))
import { DEFAULT_PALETTE, type MaterialPreset, type Palette } from '../visuals/types'
import { SECONDARY_LAYER_KINDS, normalizeLayerParams, type SecondaryLayerKind } from '../visuals/registry'
import type { BackgroundConfig, LightingConfig, LockDomain, MacroBinding, MacroDefinition, ProjectDocument, RandomizationPolicy, RecoveryDraft, SceneDocument, SecondaryLayer, Setlist, WorkspaceDocument } from './types'

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024

const SCENE_KEYS: Record<string, true> = {
  id: true, revision: true, name: true, tags: true, favorite: true,
  generatorVersion: true, values: true, layers: true, background: true,
  palette: true, lighting: true, randomization: true, macros: true,
}
const LOCK_DOMAINS: Record<string, true> = {
  object: true, motion: true, palette: true, background: true,
  lighting: true, fx: true, layers: true,
}
const PROJECT_KEYS: Record<string, true> = {
  format: true, schemaVersion: true, id: true, name: true, scenes: true,
  activeSceneId: true, createdAt: true, updatedAt: true, builtin: true,
}
const WORKSPACE_KEYS: Record<string, true> = {
  version: true, projects: true, activeProjectId: true, selectedSceneId: true, recovery: true, setlist: true,
}
const RECOVERY_KEYS: Record<string, true> = { projectId: true, scene: true }
const PARAM_KEYS: Record<string, true> = Object.fromEntries(SCENE_PARAMS.map((param) => [param.id, true]))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const HEX_COLOR = /^#[0-9a-f]{6}$/i
const LAYER_KINDS: Record<string, true> = Object.fromEntries(Object.keys(SECONDARY_LAYER_KINDS).map((kind) => [kind, true]))
const MATERIAL_PRESETS: Record<string, true> = { chrome: true, matte: true, emissive: true, wire: true }
const MACRO_NAMES = ['Energy', 'Motion', 'Density', 'Color', 'Space', 'Texture', 'FX', 'Mutation'] as const

const DEFAULT_LOOK = {
  layers: [] as SecondaryLayer[],
  background: { colors: ['#000000', '#101418'], assetId: null } as BackgroundConfig,
  palette: DEFAULT_PALETTE,
  lighting: {
    keyColor: '#ffffff', keyIntensity: 3.5, fillColor: '#ffffff',
    fillIntensity: 1, ambient: 0.4, envIntensity: 0.45,
  } as LightingConfig,
  randomization: { lockedDomains: [], intensity: 0.5 } as RandomizationPolicy,
  macros: Array.from({ length: 8 }, (_, i) => ({
    name: MACRO_NAMES[i], bindings: [],
  })) as MacroDefinition[],
}

const DEFAULT_SETLIST: Setlist = { banks: Array.from({ length: 16 }, () => new Array<string | null>(16).fill(null)) }


function hexColor(value: unknown, label: string): string {
  if (typeof value !== 'string' || !HEX_COLOR.test(value)) throw new Error(`${label} must be a #rrggbb hex color`)
  return value.toLowerCase()
}

function vec3(value: unknown, min: number, max: number, label: string): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3) throw new Error(`${label} must be an array of 3 numbers`)
  return value.map((c) => {
    if (typeof c !== 'number' || !Number.isFinite(c) || c < min || c > max) {
      throw new Error(`${label} entries must be finite numbers between ${min} and ${max}`)
    }
    return c
  }) as [number, number, number]
}

function num0to20(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 20) {
    throw new Error(`${label} must be a finite number 0..20`)
  }
  return value
}

function parseSecondaryLayer(value: unknown, index: number): SecondaryLayer {
  const input = object(value, {
    id: true, enabled: true, kind: true, seed: true, params: true,
    position: true, rotation: true, scale: true, material: true,
  }, `Scene layers[${index}]`)
  if (typeof input.kind !== 'string' || !LAYER_KINDS[input.kind]) {
    throw new Error(`Scene layers[${index}].kind must be one of ${Object.keys(LAYER_KINDS).join(', ')}`)
  }
  const kind = input.kind as SecondaryLayerKind
  if (typeof input.enabled !== 'boolean') throw new Error(`Scene layers[${index}].enabled must be a boolean`)
  if (typeof input.seed !== 'number' || !Number.isSafeInteger(input.seed) || input.seed < 0 || input.seed > 9999) {
    throw new Error(`Scene layers[${index}].seed must be an integer 0..9999`)
  }
  if (typeof input.material !== 'string' || !MATERIAL_PRESETS[input.material]) {
    throw new Error(`Scene layers[${index}].material must be chrome, matte, emissive or wire`)
  }
  if (input.params === null || typeof input.params !== 'object' || Array.isArray(input.params)) {
    throw new Error(`Scene layers[${index}].params must be an object`)
  }
  for (const key of Reflect.ownKeys(input.params)) {
    if (typeof key !== 'string') throw new Error(`Scene layers[${index}].params must have string keys`)
  }
  return {
    id: id(input.id, `Scene layers[${index}].id`),
    enabled: input.enabled,
    kind,
    seed: input.seed,
    params: normalizeLayerParams(kind, input.params as Record<string, number>),
    position: vec3(input.position, -50, 50, `Scene layers[${index}].position`),
    rotation: vec3(input.rotation, -Math.PI * 4, Math.PI * 4, `Scene layers[${index}].rotation`),
    scale: vec3(input.scale, 0.01, 20, `Scene layers[${index}].scale`),
    material: input.material as MaterialPreset,
  }
}

function parsePalette(value: unknown): Palette {
  const input = object(value, { main: true, accent: true, emission: true }, 'Scene palette')
  return {
    main: hexColor(input.main, 'Palette main'),
    accent: hexColor(input.accent, 'Palette accent'),
    emission: hexColor(input.emission, 'Palette emission'),
  }
}

function parseLighting(value: unknown): LightingConfig {
  const input = object(value, {
    keyColor: true, keyIntensity: true, fillColor: true,
    fillIntensity: true, ambient: true, envIntensity: true,
  }, 'Scene lighting')
  return {
    keyColor: hexColor(input.keyColor, 'Key light color'),
    keyIntensity: num0to20(input.keyIntensity, 'Key intensity'),
    fillColor: hexColor(input.fillColor, 'Fill light color'),
    fillIntensity: num0to20(input.fillIntensity, 'Fill intensity'),
    ambient: num0to20(input.ambient, 'Ambient'),
    envIntensity: num0to20(input.envIntensity, 'Environment intensity'),
  }
}


/** null = a binding to a structural selector, dropped on load. */
function parseMacroBinding(value: unknown, sceneIndex: string): MacroBinding | null {
  const input = object(value, { paramId: true, min: true, max: true, invert: true }, `Scene macros${sceneIndex}.binding`)
  if (typeof input.paramId !== 'string') throw new Error('Macro binding paramId must be a string')
  const def = SCENE_PARAMS.find((p) => p.id === input.paramId)
  if (!def || def.scope === 'global' || def.kind === 'toggle') {
    throw new Error(`Macro binding target must be a continuous, non-global param: ${String(input.paramId)}`)
  }
  // Structural selectors (pattern, seed, part count, symmetry) are object
  // identity — a knob on them regenerates the object every tick. The macro
  // UI never offers them, but older hand-edited projects bound seed/parts:
  // drop those bindings instead of refusing to load the whole project.
  if (def.kind === 'integer' && def.structural) return null
  const min = num0to20(input.min, 'Macro binding min')
  const max = num0to20(input.max, 'Macro binding max')
  if (max < min) throw new Error('Macro binding max must be >= min')
  if (typeof input.invert !== 'boolean') throw new Error('Macro binding invert must be a boolean')
  return { paramId: input.paramId, min, max, invert: input.invert }
}

function parseMacros(value: unknown): MacroDefinition[] {
  const raw = array(value, 8, 8, 'Scene macros')
  return raw.map((entry, index) => {
    const input = object(entry, { name: true, bindings: true }, `Scene macros[${index}]`)
    if (typeof input.name !== 'string' || input.name.length > 40) throw new Error('Macro names must be at most 40 characters')
    return {
      name: input.name,
      bindings: array(input.bindings, 0, 16, `Scene macros[${index}].bindings`)
        .map((b) => parseMacroBinding(b, `[${index}]`))
        .filter((b): b is MacroBinding => b !== null),
    }
  })
}

function parseSetlist(value: unknown): Setlist {
  const input = object(value, { banks: true }, 'Workspace setlist')
  const banks = array(input.banks, 16, 16, 'Setlist banks').map((bank, bi) =>
    array(bank, 16, 16, `Setlist banks[${bi}]`).map((slot) => {
      if (slot === null) return null
      if (typeof slot !== 'string' || !UUID.test(slot)) throw new Error(`Setlist banks[${bi}] slots must be scene UUIDs or null`)
      return slot
    }),
  )
  return { banks }
}

function parseRandomization(value: unknown): RandomizationPolicy {
  const input = object(value, { lockedDomains: true, intensity: true }, 'Scene randomization')
  const domains = array(input.lockedDomains, 0, 7, 'Randomization lockedDomains')
  const unique: LockDomain[] = []
  for (const domain of domains) {
    if (typeof domain !== 'string' || !LOCK_DOMAINS[domain]) {
      throw new Error('Randomization lockedDomains entries must be valid lock domains')
    }
    if (!unique.includes(domain as LockDomain)) unique.push(domain as LockDomain)
  }
  if (typeof input.intensity !== 'number' || !Number.isFinite(input.intensity)
    || input.intensity < 0 || input.intensity > 1) {
    throw new Error('Randomization intensity must be a finite number 0..1')
  }
  return { lockedDomains: unique, intensity: input.intensity }
}
function parseBackground(value: unknown): BackgroundConfig {
  const input = object(value, { colors: true, assetId: true }, 'Scene background')
  const colors = array(input.colors, 2, 2, 'Scene background colors')
  let assetId: string | null = null
  if (input.assetId !== null) {
    if (typeof input.assetId !== 'string' || !UUID.test(input.assetId)) {
      throw new Error('Scene background assetId must be a UUID or null')
    }
    assetId = input.assetId
  }
  return {
    colors: [hexColor(colors[0], 'Background color 1'), hexColor(colors[1], 'Background color 2')],
    assetId,
  }
}

function object(value: unknown, keys: Record<string, true>, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new Error(`${label} must be a plain object`)
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !Object.hasOwn(keys, key)) {
      throw new Error(`${label} contains an unknown field: ${String(key)}`)
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      throw new Error(`${label}.${key} must be a data field`)
    }
  }
  for (const key of Object.keys(keys)) {
    if (!Object.hasOwn(value, key)) throw new Error(`${label}.${key} is required`)
  }
  return value as Record<string, unknown>
}

function array(value: unknown, min: number, max: number, label: string): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new Error(`${label} must contain ${min} to ${max} items`)
  }
  if (Reflect.ownKeys(value).length !== value.length + 1) {
    throw new Error(`${label} must be a plain array`)
  }
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index)
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      throw new Error(`${label} must contain only data items`)
    }
  }
  return value
}

function id(value: unknown, label: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error(`${label} must be a UUID`)
  return value
}

function name(value: unknown, label: string, allowBlank = false): string {
  if (typeof value !== 'string' || value.length > 120 || (!allowBlank && value.trim().length === 0)) {
    throw new Error(`${label} must contain 1 to 120 characters`)
  }
  return value
}

function date(value: unknown, label: string): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))
    || new Date(value).toISOString() !== value) {
    throw new Error(`${label} must be a valid ISO timestamp`)
  }
  return value
}

export function validateSceneValues(value: unknown): Record<string, number> {
  const input = object(value, PARAM_KEYS, 'Scene values')
  const values: Record<string, number> = {}
  for (const param of SCENE_PARAMS) {
    const candidate = input[param.id]
    if (typeof candidate !== 'number' || !Number.isFinite(candidate)
      || candidate < param.min || candidate > param.max) {
      throw new Error(`${param.label} must be a finite number between ${param.min} and ${param.max}`)
    }
    if (param.toggle && candidate !== 0 && candidate !== 1) {
      throw new Error(`${param.label} must be 0 or 1`)
    }
    if (param.step) {
      const steps = candidate / param.step
      if (Math.abs(steps - Math.round(steps)) > Number.EPSILON * Math.max(1, Math.abs(steps)) * 4) {
        throw new Error(`${param.label} must be a multiple of ${param.step}`)
      }
    }
    values[param.id] = candidate
  }
  return values
}

function scene(value: unknown, allowBlankName: boolean): SceneDocument {
  // Pre-fill look fields so older saved scenes (before layers/palette existed)
  // upgrade transparently; the object() guard still rejects unknown keys in
  // whatever the caller supplied.
  const raw = value as { background?: { assetId?: unknown } }
  // The value spread runs first so saved data wins; the background is then
  // re-merged field-by-field (workspaces saved before assetId existed lack it).
  const upgraded = {
    ...DEFAULT_LOOK,
    ...(value as object),
    background: { ...DEFAULT_LOOK.background, ...(raw.background ?? {}) },
  }
  const input = object(upgraded, SCENE_KEYS, 'Scene')
  if (input.generatorVersion !== 1) throw new Error('Unsupported scene generator version')
  if (typeof input.revision !== 'number' || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw new Error('Scene revision must be a positive safe integer')
  }
  if (typeof input.favorite !== 'boolean') throw new Error('Scene favorite must be a boolean')
  const tags = array(input.tags, 0, 32, 'Scene tags').map((tag) => {
    if (typeof tag !== 'string' || tag.length > 40) throw new Error('Scene tags must be strings of at most 40 characters')
    return tag
  })
  return {
    id: id(input.id, 'Scene ID'),
    revision: input.revision,
    name: name(input.name, 'Scene name', allowBlankName),
    tags,
    favorite: input.favorite,
    generatorVersion: 1,
    values: validateSceneValues({
      ...Object.fromEntries(SCENE_PARAMS.map((param) => [param.id, param.default])),
      // Scenes saved before an automation param became global still carry
      // the key; drop it (global params are performance state, not scene data).
      ...Object.fromEntries(
        Object.entries(input.values as Record<string, unknown>).filter(
          ([paramId]) => PARAMS_BY_ID.get(paramId)?.scope !== 'global',
        ),
      ),
    }),
    layers: array(input.layers, 0, 2, 'Scene layers').map(parseSecondaryLayer),
    background: parseBackground(input.background),
    palette: parsePalette(input.palette),
    lighting: parseLighting(input.lighting),
    randomization: parseRandomization(input.randomization),
    macros: parseMacros(input.macros),
  }
}

export function parseScene(value: unknown): SceneDocument {
  return scene(value, false)
}

function uniqueIds(values: readonly { id: string }[], label: string): void {
  const seen: Record<string, true> = {}
  for (const value of values) {
    if (Object.hasOwn(seen, value.id)) throw new Error(`${label} contains duplicate IDs`)
    seen[value.id] = true
  }
}

export function parseProject(value: unknown): ProjectDocument {
  // builtin is optional; prefill undefined so the required-key guard passes
  // while absence still serializes back out (the output only sets it for true).
  const input = object({ builtin: undefined, ...(value as object) }, PROJECT_KEYS, 'Project')
  if (input.format !== 'vj-project') throw new Error('Not a VJ project')
  if (input.schemaVersion !== 1) throw new Error('Unsupported project schema version')
  const scenes = array(input.scenes, 1, 1000, 'Project scenes').map(parseScene)
  uniqueIds(scenes, 'Project scenes')
  const activeSceneId = id(input.activeSceneId, 'Active scene ID')
  if (!scenes.some((entry) => entry.id === activeSceneId)) throw new Error('Active scene does not exist in the project')
  const createdAt = date(input.createdAt, 'Project creation date')
  const updatedAt = date(input.updatedAt, 'Project update date')
  if (Date.parse(updatedAt) < Date.parse(createdAt)) throw new Error('Project update date precedes its creation')
  if (input.builtin !== false && input.builtin !== undefined && input.builtin !== true) {
    throw new Error('Project builtin must be true when present')
  }
  return {
    format: 'vj-project',
    schemaVersion: 1,
    id: id(input.id, 'Project ID'),
    name: name(input.name, 'Project name'),
    scenes,
    activeSceneId,
    createdAt,
    updatedAt,
    ...(input.builtin === true ? { builtin: true as const } : {}),
  }
}

export function parseWorkspace(value: unknown): WorkspaceDocument {
  const upgraded = { setlist: DEFAULT_SETLIST, ...(value as object) }
  const input = object(upgraded, WORKSPACE_KEYS, 'Workspace')
  if (input.version !== 1) throw new Error('Unsupported workspace version')
  const projects = array(input.projects, 1, 50, 'Workspace projects').map(parseProject)
  uniqueIds(projects, 'Workspace projects')
  const activeProjectId = id(input.activeProjectId, 'Active project ID')
  const project = projects.find((entry) => entry.id === activeProjectId)
  if (!project) throw new Error('Active project does not exist in the workspace')
  const selectedSceneId = id(input.selectedSceneId, 'Selected scene ID')
  if (!project.scenes.some((entry) => entry.id === selectedSceneId)) {
    throw new Error('Selected scene does not exist in the active project')
  }
  let recovery: RecoveryDraft | null = null
  if (input.recovery !== null) {
    const candidate = object(input.recovery, RECOVERY_KEYS, 'Recovery draft')
    const projectId = id(candidate.projectId, 'Recovery project ID')
    const recoveryProject = projects.find((entry) => entry.id === projectId)
    const recoveryScene = scene(candidate.scene, true)
    if (!recoveryProject?.scenes.some((entry) => entry.id === recoveryScene.id)) {
      throw new Error('Recovery draft does not reference an existing project scene')
    }
    recovery = { projectId, scene: recoveryScene }
  }
  // A pad whose scene is gone (deleted, or its project removed) is an empty
  // pad, not a corrupt workspace: rejecting it made every later save —
  // including the delete itself — fail once any pad held the scene.
  const known = new Set(projects.flatMap((p) => p.scenes.map((s) => s.id)))
  const setlist = {
    banks: parseSetlist(input.setlist).banks.map((bank) => bank.map((slot) => (slot !== null && known.has(slot) ? slot : null))),
  }
  return { version: 1, projects, activeProjectId, selectedSceneId, recovery, setlist }
}
