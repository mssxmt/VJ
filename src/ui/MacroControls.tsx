import { useState } from 'react'
import { useSceneStore } from '../scenes/store'
import { useMacroStore, getActiveMacros } from '../control/macros'
import { SCENE_PARAMS } from '../control/params'
import type { MacroBinding } from '../scenes/types'

const CONTINUOUS_PARAMS = SCENE_PARAMS.filter((p) => p.kind === 'continuous')

/** Eight live macro sliders (performance overlay) + a Draft binding editor
 *  for the selected scene's macros. Slider moves are LIVE (performance
 *  state); binding edits write the Draft like every other look field. */
export function MacroControls() {
  const draft = useSceneStore((s) => s.draft)
  const status = useSceneStore((s) => s.status)
  const busy = useSceneStore((s) => s.busy)
  const values = useMacroStore((s) => s.values)
  const setMacro = useMacroStore((s) => s.setMacro)
  const [editing, setEditing] = useState(false)
  if (status !== 'ready' || !draft) return null

  const liveMacros = getActiveMacros() ?? draft.macros
  const disabled = busy

  const commitMacros = (macros: typeof draft.macros) => {
    useSceneStore.getState().setDraftMacros(macros)
  }
  const setDraftMacro = (index: number, patch: Partial<typeof draft.macros[number]>) => {
    commitMacros(draft.macros.map((m, i) => (i === index ? { ...m, ...patch } : m)))
  }
  const addBinding = (index: number, binding: MacroBinding) => {
    commitMacros(draft.macros.map((m, i) => (i === index ? { ...m, bindings: [...m.bindings, binding] } : m)))
  }
  const removeBinding = (index: number, bindingIndex: number) => {
    commitMacros(draft.macros.map((m, i) => (i === index ? { ...m, bindings: m.bindings.filter((_, bi) => bi !== bindingIndex) } : m)))
  }

  return (
    <details className="macro-panel">
      <summary>Macros — 8 live knobs <small>(bindings saved per scene)</small></summary>
      <div className="macro-sliders">
        {draft.macros.map((macro, index) => (
          <label key={index} className="macro-slider" title={macro.bindings.length ? macro.bindings.map((b) => b.paramId).join(', ') : 'Unassigned — expand to bind'}>
            <span>{macro.name || `M${index + 1}`}{macro.bindings.length > 0 ? ` (${macro.bindings.length})` : ''}</span>
            <input
              type="range"
              aria-label={`Macro ${index + 1}: ${liveMacros[index]?.name ?? ''}`}
              min={0}
              max={1}
              step={0.01}
              value={values[index]}
              disabled={disabled}
              onChange={(e) => setMacro(index, Number(e.target.value))}
            />
          </label>
        ))}
      </div>
      <button aria-expanded={editing} onClick={() => setEditing((v) => !v)}>{editing ? 'Hide bindings' : 'Edit bindings (Draft)'}</button>
      {editing && (
        <div className="macro-bindings">
          {draft.macros.map((macro, index) => (
            <div key={index} className="macro-row">
              <input
                aria-label={`Macro ${index + 1} name`}
                value={macro.name}
                maxLength={40}
                disabled={disabled}
                onChange={(e) => setDraftMacro(index, { name: e.target.value })}
              />
              {macro.bindings.map((binding, bi) => (
                <div key={bi} className="scene-toolbar">
                  <select
                    aria-label={`Macro ${index + 1} binding ${bi + 1} target`}
                    value={binding.paramId}
                    disabled={disabled}
                    onChange={(e) => {
                      const def = CONTINUOUS_PARAMS.find((p) => p.id === e.target.value)!
                      commitMacros(draft.macros.map((m, i) => i === index
                        ? { ...m, bindings: m.bindings.map((b, j) => j === bi ? { ...b, paramId: def.id, min: def.min, max: def.max } : b) }
                        : m))
                    }}
                  >
                    {CONTINUOUS_PARAMS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                  <label className="world-number"><span>min</span>
                    <input type="number" aria-label="min" step={0.05} value={binding.min} disabled={disabled}
                      onChange={(e) => {
                        commitMacros(draft.macros.map((m, i) => i === index
                          ? { ...m, bindings: m.bindings.map((b, j) => j === bi ? { ...b, min: Math.min(b.max, Number(e.target.value)) } : b) }
                          : m))
                      }} />
                  </label>
                  <label className="world-number"><span>max</span>
                    <input type="number" aria-label="max" step={0.05} value={binding.max} disabled={disabled}
                      onChange={(e) => {
                        commitMacros(draft.macros.map((m, i) => i === index
                          ? { ...m, bindings: m.bindings.map((b, j) => j === bi ? { ...b, max: Math.max(b.min, Number(e.target.value)) } : b) }
                          : m))
                      }} />
                  </label>
                  <label className="scene-check" title="Invert the knob direction">
                    <input type="checkbox" checked={binding.invert} disabled={disabled}
                      onChange={(e) => {
                        commitMacros(draft.macros.map((m, i) => i === index
                          ? { ...m, bindings: m.bindings.map((b, j) => j === bi ? { ...b, invert: e.target.checked } : b) }
                          : m))
                      }} />inv
                  </label>
                  <button disabled={disabled} onClick={() => removeBinding(index, bi)}>×</button>
                </div>
              ))}
              <button disabled={disabled || macro.bindings.length >= 16} onClick={() => {
                const def = CONTINUOUS_PARAMS[0]
                addBinding(index, { paramId: def.id, min: def.min, max: def.max, invert: false })
              }}>+ bind</button>
            </div>
          ))}
        </div>
      )}
    </details>
  )
}
