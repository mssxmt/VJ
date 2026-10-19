import { describe, expect, it } from 'vitest'

// static imports for the scale test (no dynamic import in source)
import { buildAllPresets, buildPreset, ROLES } from './scenes'
import { WORLDS } from './worlds'
import { parseScene } from '../scenes/schema'
import { createScene, createWorkspace } from '../scenes/defaults'
import { parseWorkspace } from '../scenes/schema'

describe('preset scenes', () => {
  it('builds exactly 64 presets with unique ids and valid documents', () => {
    const presets = buildAllPresets()
    expect(presets).toHaveLength(64)
    const ids = new Set(presets.map((s) => s.id))
    expect(ids.size).toBe(64)
    for (const preset of presets) {
      expect(() => parseScene(preset)).not.toThrow()
    }
  })

  it('is deterministic: the same indices build the identical document', () => {
    const a = buildPreset(3, 4)
    const b = buildPreset(3, 4)
    expect(a).toEqual(b)
  })

  it('all eight worlds are present and distinguishable by palette', () => {
    const presets = buildAllPresets()
    const palettes = new Set(presets.map((s) => s.palette.main + s.palette.emission))
    expect(palettes.size).toBe(8)
    expect(WORLDS).toHaveLength(8)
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
      const scene = buildPreset(i % 8, i % 8)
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
