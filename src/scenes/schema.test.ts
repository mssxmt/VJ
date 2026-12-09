import { describe, expect, it } from 'vitest'
import { PARAMS, SCENE_PARAMS, findParam } from '../control/params'

const PARAMS_MODULE = { SCENE_PARAMS, findParam }
import { createProject, createScene, createWorkspace } from './defaults'
import { parseProject, parseScene, parseWorkspace, validateSceneValues } from './schema'
import { SECONDARY_LAYER_KINDS, defaultLayerParams, type SecondaryLayerKind } from '../visuals/registry'

const UNKNOWN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

describe('scene document boundaries', () => {
  it('roundtrips every current renderer control without persisting global performance controls', () => {
    const live = Object.fromEntries(PARAMS.map((param) => [param.id, param.max]))
    const scene = createScene('Captured Machine', live)
    const project = createProject()
    project.scenes = [scene]
    project.activeSceneId = scene.id

    const restored = parseProject(JSON.parse(JSON.stringify(project)))

    expect(restored).toEqual(project)
    expect(restored.scenes[0].values).toEqual(Object.fromEntries(SCENE_PARAMS.map((param) => [param.id, param.max])))
    for (const global of PARAMS.filter((param) => param.scope === 'global')) {
      expect(restored.scenes[0].values).not.toHaveProperty(global.id)
      expect(() => validateSceneValues({ ...scene.values, [global.id]: global.default })).toThrow()
    }
  })

  it('keeps the old numeric settings when starting a Current Machine', () => {
    const scene = createScene()
    expect(scene.values).toEqual(Object.fromEntries(SCENE_PARAMS.map((param) => [param.id, param.default])))
    expect(parseScene(scene).name).toBe('Current Machine')
  })

  it('does not share mutable scene values, tags, or project arrays with parsed input or other defaults', () => {
    const workspace = createWorkspace()
    workspace.projects[0].scenes[0].tags = ['original']
    const restored = parseWorkspace(workspace)
    const independent = createWorkspace()

    restored.projects[0].scenes[0].values['machine.seed'] = 99
    restored.projects[0].scenes[0].tags.push('changed')
    restored.projects.push(createProject())

    expect(workspace.projects[0].scenes[0].values['machine.seed']).toBe(1)
    expect(workspace.projects[0].scenes[0].tags).toEqual(['original'])
    expect(workspace.projects).toHaveLength(1)
    expect(independent.projects[0].scenes[0].values['machine.seed']).toBe(1)
    expect(independent.projects[0].scenes[0].id).not.toBe(workspace.projects[0].scenes[0].id)
  })

  it('rejects missing, additional, and prototype-related fields recursively', () => {
    const scene = createScene()
    const missing = { ...scene.values }
    delete missing['machine.seed']
    expect(() => validateSceneValues(missing)).toThrow()
    expect(() => parseScene({ ...scene, unexpected: true })).toThrow()
    expect(() => parseProject({ ...createProject(), unexpected: true })).toThrow()
    expect(() => parseWorkspace({ ...createWorkspace(), unexpected: true })).toThrow()
    const dangerous: unknown = JSON.parse(`{"__proto__":{},${JSON.stringify(scene.values).slice(1)}`)
    expect(() => validateSceneValues(dangerous)).toThrow()
    const inherited: unknown = Object.create(scene)
    expect(() => parseScene(inherited)).toThrow()
  })

  it('rejects nonfinite, out-of-range, fractional integer and fractional toggle controls rather than normalizing imports', () => {
    const values = createScene().values
    expect(() => validateSceneValues({ ...values, 'effects.glitch': Number.NaN })).toThrow()
    expect(() => validateSceneValues({ ...values, 'camera.distance': 31 })).toThrow()
    expect(() => validateSceneValues({ ...values, 'machine.seed': 1.5 })).toThrow()
    expect(() => validateSceneValues({ ...values, 'effects.kickRings': 0.5 })).toThrow()
    expect(() => validateSceneValues({ ...values, 'machine.seed': '1' })).toThrow()
  })

  it('rejects incompatible versions and invalid identities', () => {
    expect(() => parseScene({ ...createScene(), generatorVersion: 2 })).toThrow()
    expect(() => parseProject({ ...createProject(), schemaVersion: 0 })).toThrow()
    expect(() => parseWorkspace({ ...createWorkspace(), version: 2 })).toThrow()
    expect(() => parseProject({ ...createProject(), format: 'other' })).toThrow()
    expect(() => parseScene({ ...createScene(), id: 'not-an-id' })).toThrow()
    expect(() => parseScene({ ...createScene(), revision: 0 })).toThrow()
    expect(() => parseScene({ ...createScene(), revision: Number.MAX_SAFE_INTEGER + 1 })).toThrow()
  })

  it('rejects dangling program, project, editor, and recovery references', () => {
    const workspace = createWorkspace()
    const project = workspace.projects[0]
    expect(() => parseProject({ ...project, activeSceneId: UNKNOWN_ID })).toThrow()
    expect(() => parseWorkspace({ ...workspace, activeProjectId: UNKNOWN_ID })).toThrow()
    expect(() => parseWorkspace({ ...workspace, selectedSceneId: UNKNOWN_ID })).toThrow()
    expect(() => parseWorkspace({ ...workspace, recovery: { projectId: UNKNOWN_ID, scene: project.scenes[0] } })).toThrow()
    expect(() => parseWorkspace({ ...workspace, recovery: { projectId: project.id, scene: createScene() } })).toThrow()
  })

  it('accepts a layer of every registered family with its default params, and rejects unknown families', () => {
    const layerOf = (kind: string) => ({
      id: UNKNOWN_ID, enabled: true, kind, seed: 7,
      params: kind in SECONDARY_LAYER_KINDS ? defaultLayerParams(kind as SecondaryLayerKind) : {},
      position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], material: 'wire',
    })
    for (const kind of Object.keys(SECONDARY_LAYER_KINDS)) {
      expect(parseScene({ ...createScene(), layers: [layerOf(kind)] }).layers[0].kind).toBe(kind)
    }
    expect(() => parseScene({ ...createScene(), layers: [layerOf('lasers')] })).toThrow(/must be one of/)
  })

  it('loads a stored conduits layer that still carries the retired valves param, dropping it', () => {
    const layer = {
      id: UNKNOWN_ID, enabled: true, kind: 'conduits', seed: 7,
      params: { ...defaultLayerParams('conduits'), valves: 0.4 },
      position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], material: 'chrome',
    }
    const parsed = parseScene({ ...createScene(), layers: [layer] }).layers[0]
    expect(parsed.params).toEqual(defaultLayerParams('conduits'))
    expect(parsed.params).not.toHaveProperty('valves')
  })

  it('empties pads whose scene no longer exists instead of rejecting the workspace', () => {
    const workspace = createWorkspace()
    const kept = workspace.projects[0].scenes[0].id
    const banks = Array.from({ length: 16 }, () => new Array<string | null>(16).fill(null))
    banks[0][0] = kept
    banks[3][7] = UNKNOWN_ID
    const parsed = parseWorkspace({ ...workspace, setlist: { banks } })
    expect(parsed.setlist.banks[0][0]).toBe(kept)
    expect(parsed.setlist.banks[3][7]).toBeNull()
    // Malformed slots are still corruption, not a missing scene.
    banks[3][7] = 'not-a-uuid'
    expect(() => parseWorkspace({ ...workspace, setlist: { banks } })).toThrow()
  })

  it('rejects duplicate project and scene IDs', () => {
    const workspace = createWorkspace()
    const project = workspace.projects[0]
    expect(() => parseProject({ ...project, scenes: [project.scenes[0], project.scenes[0]] })).toThrow()
    expect(() => parseWorkspace({ ...workspace, projects: [project, project] })).toThrow()
  })

  it('recovers unfinished names without allowing blank names in saved projects', () => {
    const workspace = createWorkspace()
    const project = workspace.projects[0]
    for (const name of ['', '   ', 'Scene ']) {
      const draft = { ...project.scenes[0], name }
      workspace.recovery = { projectId: project.id, scene: draft }
      expect(parseWorkspace(JSON.parse(JSON.stringify(workspace))).recovery?.scene.name).toBe(name)
    }
    expect(() => parseScene({ ...project.scenes[0], name: '' })).toThrow()
    expect(() => parseProject({ ...project, scenes: [{ ...project.scenes[0], name: '   ' }] })).toThrow()
    expect(() => parseWorkspace({ ...workspace, recovery: { projectId: project.id, scene: { ...project.scenes[0], name: 'x'.repeat(121) } } })).toThrow()
  })

  it('enforces collection and text limits before accepting documents', () => {
    const scene = createScene()
    const project = createProject()
    expect(() => parseScene({ ...scene, name: 'x'.repeat(121) })).toThrow()
    expect(() => parseScene({ ...scene, tags: Array.from({ length: 33 }, () => 'tag') })).toThrow()
    expect(() => parseScene({ ...scene, tags: ['x'.repeat(41)] })).toThrow()
    expect(() => parseScene({ ...scene, tags: [1] })).toThrow()
    expect(() => parseProject({ ...project, scenes: [] })).toThrow()
    expect(() => parseProject({ ...project, scenes: Array.from({ length: 1001 }, () => scene) })).toThrow()
    expect(() => parseWorkspace({ ...createWorkspace(), projects: Array.from({ length: 51 }, () => project) })).toThrow()
  })

  it('rejects invalid dates instead of silently rolling them into a different calendar date', () => {
    const project = createProject()
    expect(() => parseProject({ ...project, createdAt: '2026-02-30T00:00:00.000Z' })).toThrow()
    expect(() => parseProject({ ...project, updatedAt: 'not a date' })).toThrow()
    expect(() => parseProject({ ...project, createdAt: '2026-10-04T01:00:00.000Z', updatedAt: '2026-10-04T00:00:00.000Z' })).toThrow()
  })
})

describe('numeric-param forward compatibility', () => {
  it('loads a workspace saved before a param existed with that param defaulted', () => {
    const modern = parseWorkspace(createWorkspaceForTest())
    // Simulate an old save: strip a param that a later app version added.
    const legacy = JSON.parse(JSON.stringify(modern)) as Record<string, unknown>
    for (const project of (legacy.projects as { scenes: { values: Record<string, unknown> }[] }[])) {
      for (const scene of project.scenes) delete scene.values['machine.visible']
    }
    const reloaded = parseWorkspace(legacy)
    const scene = reloaded.projects[0].scenes[0]
    expect(scene.values['machine.visible']).toBe(1)
    // A present-but-invalid value still rejects (no silent healing).
    const broken = JSON.parse(JSON.stringify(legacy)) as typeof legacy
    const badScene = (broken.projects as { scenes: { values: Record<string, unknown> }[] }[])[0].scenes[0]
    badScene.values['machine.visible'] = 7
    expect(() => parseWorkspace(broken)).toThrow(/machine\.visible|0 and 1|between/i)
  })
})

function createWorkspaceForTest() {
  const legacyScene = createScene('Old')
  const projectId = crypto.randomUUID()
  return {
    version: 1 as const,
    projects: [{
      format: 'vj-project' as const,
      schemaVersion: 1 as const,
      id: projectId,
      name: 'Legacy',
      scenes: [legacyScene],
      activeSceneId: legacyScene.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }],
    activeProjectId: projectId,
    selectedSceneId: legacyScene.id,
    recovery: null,
  }
}

describe('global-scope automation params', () => {
  it('scene commits never carry automation state (global scope)', () => {
    const { SCENE_PARAMS, findParam } = PARAMS_MODULE
    for (const id of ['auto.master', 'auto.variation', 'auto.director', 'auto.directorBars', 'audio.gain', 'punch.trigger']) {
      expect(SCENE_PARAMS.some((p) => p.id === id)).toBe(false)
      expect(findParam(id)?.scope).toBe('global')
    }
  })

  it('old saves carrying auto.* keys load with those keys dropped', () => {
    const workspace = createWorkspaceForTest()
    const legacy = JSON.parse(JSON.stringify(workspace)) as typeof workspace
    const project = legacy.projects[0] as unknown as { scenes: { values: Record<string, unknown> }[] }
    project.scenes[0].values['auto.master'] = 1
    project.scenes[0].values['auto.director'] = 1
    const reloaded = parseWorkspace(legacy)
    const values = reloaded.projects[0].scenes[0].values as Record<string, number>
    expect(Object.hasOwn(values, 'auto.master')).toBe(false)
    expect(Object.hasOwn(values, 'auto.director')).toBe(false)
  })
})
