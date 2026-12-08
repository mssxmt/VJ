import { describe, expect, it } from 'vitest'

// static imports for the scale test (no dynamic import in source)
import { buildAllPresets, buildPreset, isPresetSceneId, presetLayerId, ROLES } from './scenes'
import { WORLDS } from './worlds'
import { PATTERNS } from '../machine/patterns'
import { SECONDARY_LAYER_KINDS } from '../visuals/registry'
import { CAMERA_MODES } from '../camera/modes'
import { PRESET_PROJECT_ID, withPresets } from './index'
import { parseScene } from '../scenes/schema'
import { createScene, createWorkspace } from '../scenes/defaults'
import { parseWorkspace } from '../scenes/schema'

describe('preset scenes', () => {
  it('builds one preset per world x role with unique ids and valid documents', () => {
    const presets = buildAllPresets()
    expect(presets).toHaveLength(WORLDS.length * ROLES.length)
    expect(new Set(presets.map((s) => s.id)).size).toBe(presets.length)
    for (const preset of presets) {
      expect(() => parseScene(preset)).not.toThrow()
    }
  })

  it('keeps the original preset ids stable so stored pads still resolve', () => {
    // world 3 / role 4 was shipped before worlds were appended
    expect(buildPreset(3, 4).id).toBe('0000003a-004b-4000-8000-00000000c0de')
    expect(isPresetSceneId(buildPreset(3, 4).id)).toBe(true)
    expect(isPresetSceneId(crypto.randomUUID())).toBe(false)
  })

  it('keeps layer ids valid UUIDs for worlds far beyond the current count', () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    for (const index of [0, 14, 15, 16, 255, 4095]) expect(presetLayerId(index)).toMatch(uuid)
    expect(new Set([0, 15, 16, 255].map(presetLayerId)).size).toBe(4)
  })

  it('is deterministic: the same indices build the identical document', () => {
    const a = buildPreset(3, 4)
    const b = buildPreset(3, 4)
    expect(a).toEqual(b)
  })

  it('every world is distinguishable by palette', () => {
    const presets = buildAllPresets()
    const palettes = new Set(presets.map((s) => s.palette.main + s.palette.emission))
    expect(palettes.size).toBe(WORLDS.length)
  })

  it('worlds cover every object pattern, layer family and camera mode', () => {
    expect(new Set(WORLDS.map((w) => w.pattern))).toEqual(new Set(PATTERNS.map((_, i) => i)))
    // Ribbons stays a user-pickable family, but no world opens on it: the
    // organic strands were replaced by plant piping in the mechanical worlds.
    const featured = Object.keys(SECONDARY_LAYER_KINDS).filter((k) => k !== 'ribbons')
    expect(new Set(WORLDS.flatMap((w) => (w.layer ? [w.layer.kind] : [])))).toEqual(new Set(featured))
    expect(new Set(WORLDS.map((w) => w.camera))).toEqual(new Set(CAMERA_MODES.map((_, i) => i)))
  })

  it('no two worlds share the same pattern + layer + camera combination', () => {
    const combos = WORLDS.map((w) => `${w.pattern}|${w.layer?.kind ?? '-'}|${w.camera}`)
    expect(new Set(combos).size).toBe(WORLDS.length)
  })

  it('a world\'s presets carry its pattern and framing into the scene values', () => {
    WORLDS.forEach((world, w) => {
      const groove = buildPreset(w, 1)
      expect(groove.values['machine.pattern']).toBe(world.pattern)
      expect(groove.values['camera.mode']).toBe(world.camera)
      expect(groove.values['machine.partCount']).toBe(world.partCount)
    })
  })

  it('roles differ beyond the seed: at least two params move vs the world base', () => {
    // compare each role against the world's groove variant as reference
    for (let w = 0; w < WORLDS.length; w++) {
      const groove = buildPreset(w, 1)
      for (let r = 0; r < ROLES.length; r++) {
        if (r === 1) continue
        const scene = buildPreset(w, r)
        const changed = Object.keys(scene.values).filter(
          (id) => id !== 'machine.seed' && scene.values[id] !== groove.values[id],
        )
        expect(changed.length).toBeGreaterThanOrEqual(2)
      }
    }
  })

  it('presets never collide with user scene ids (deterministic namespace)', () => {
    const user = createScene('User')
    const presets = buildAllPresets()
    expect(presets.some((p) => p.id === user.id)).toBe(false)
  })
})

describe('preset library scale', () => {
  it('a 1000-scene workspace parses within a sane budget (measured)', () => {
    const base = createWorkspace()
    const scenes = []
    for (let i = 0; i < 1000; i++) {
      const scene = buildPreset(i % WORLDS.length, i % ROLES.length)
      scene.id = crypto.randomUUID()
      scene.name = `Scale ${i}`
      scene.tags = []
      scenes.push(scene)
    }
    
    const workspace = { ...base, projects: [{ ...base.projects[0]!, scenes, activeSceneId: scenes[0]!.id }], selectedSceneId: scenes[0]!.id }
    const t0 = performance.now()
    const parsed = parseWorkspace(workspace)
    const ms = performance.now() - t0
    expect(parsed.projects[0]!.scenes).toHaveLength(1000)
    // Budget: parsing must stay interactive (CI variance tolerated).
    expect(ms).toBeLessThan(5000)
  })
})

describe('preset project refresh', () => {
  it('replaces a stored preset project with the current build, keeping the playing preset and user projects', () => {
    const base = createWorkspace()
    const seeded = withPresets(base)
    const stale = seeded.projects.find((p) => p.id === PRESET_PROJECT_ID)!
    const playing = stale.scenes[10]!
    const old = {
      ...stale,
      name: 'Presets (64)',
      scenes: stale.scenes.slice(0, 64).map((s) => ({ ...s, name: `${s.name} (old)`, values: { ...s.values, 'machine.pattern': 0 } })),
      activeSceneId: playing.id,
    }
    const workspace = { ...seeded, projects: seeded.projects.map((p) => (p.id === PRESET_PROJECT_ID ? old : p)) }

    const refreshed = withPresets(workspace)
    const presets = refreshed.projects.find((p) => p.id === PRESET_PROJECT_ID)!
    expect(presets.scenes).toHaveLength(WORLDS.length * ROLES.length)
    expect(presets.scenes.some((s) => s.name.endsWith('(old)'))).toBe(false)
    expect(presets.name).toBe(`Presets (${presets.scenes.length})`)
    expect(presets.activeSceneId).toBe(playing.id)
    expect(refreshed.projects[0]).toBe(workspace.projects[0])
    expect(() => parseWorkspace(refreshed)).not.toThrow()
  })

  it('falls back to the first preset when the selected one no longer ships', () => {
    const seeded = withPresets(createWorkspace())
    const presets = seeded.projects.find((p) => p.id === PRESET_PROJECT_ID)!
    // A preset-shaped id this build no longer produces (world 0xfff).
    const ghost = { ...presets.scenes[0]!, id: '0000fffa-000b-4000-8000-00000000c0de', name: 'Retired' }
    const workspace = {
      ...seeded,
      activeProjectId: PRESET_PROJECT_ID,
      selectedSceneId: ghost.id,
      projects: seeded.projects.map((p) => (p.id === PRESET_PROJECT_ID ? { ...p, scenes: [...p.scenes, ghost], activeSceneId: ghost.id } : p)),
      recovery: { projectId: PRESET_PROJECT_ID, scene: ghost },
    }
    const refreshed = withPresets(workspace)
    const fresh = refreshed.projects.find((p) => p.id === PRESET_PROJECT_ID)!
    expect(fresh.activeSceneId).toBe(fresh.scenes[0]!.id)
    expect(refreshed.selectedSceneId).toBe(fresh.scenes[0]!.id)
    expect(refreshed.recovery).toBeNull()
    expect(() => parseWorkspace(refreshed)).not.toThrow()
  })

  it("keeps the user's own scenes saved into the presets project", () => {
    const seeded = withPresets(createWorkspace())
    const presets = seeded.projects.find((p) => p.id === PRESET_PROJECT_ID)!
    const mine = { ...presets.scenes[5]!, id: crypto.randomUUID(), name: 'My copy' }
    const workspace = {
      ...seeded,
      activeProjectId: PRESET_PROJECT_ID,
      selectedSceneId: mine.id,
      projects: seeded.projects.map((p) => (p.id === PRESET_PROJECT_ID ? { ...p, scenes: [...p.scenes, mine], activeSceneId: mine.id } : p)),
      recovery: { projectId: PRESET_PROJECT_ID, scene: { ...mine, name: 'My copy (editing)' } },
    }
    const refreshed = withPresets(workspace)
    const fresh = refreshed.projects.find((p) => p.id === PRESET_PROJECT_ID)!
    expect(fresh.scenes.at(-1)).toEqual(mine)
    expect(fresh.scenes).toHaveLength(WORLDS.length * ROLES.length + 1)
    expect(fresh.activeSceneId).toBe(mine.id)
    expect(refreshed.selectedSceneId).toBe(mine.id)
    expect(refreshed.recovery?.scene.name).toBe('My copy (editing)')
    expect(() => parseWorkspace(refreshed)).not.toThrow()
  })
})
