import { useRef, type ChangeEvent } from 'react'
import { useMidiStore } from '../midi/midi'
import { describeTarget, type BindingTarget } from '../midi/mapping'
import { SCENE_PARAMS, PARAMS } from '../control/params'
import { MAX_IMPORT_BYTES } from '../scenes/schema'

const CONTINUOUS_SCENE_PARAMS = SCENE_PARAMS.filter((p) => p.kind === 'continuous')

const ACTION_TARGETS: readonly { target: BindingTarget; label: string }[] = [
  { target: { kind: 'sceneNext' }, label: 'Next scene' },
  { target: { kind: 'scenePrevious' }, label: 'Previous scene' },
  { target: { kind: 'bankNext' }, label: 'Next bank' },
  { target: { kind: 'bankPrevious' }, label: 'Previous bank' },
  { target: { kind: 'crossfade' }, label: 'Crossfader' },
  { target: { kind: 'blackout' }, label: 'Blackout' },
  { target: { kind: 'transportTap' }, label: 'Tap tempo' },
  { target: { kind: 'transportStart' }, label: 'Transport start' },
  { target: { kind: 'transportStop' }, label: 'Transport stop' },
  { target: { kind: 'punchHold' }, label: 'Punch hold' },
]

const PAD_TARGETS: readonly { target: BindingTarget; label: string }[] = Array.from(
  { length: 16 }, (_, bank) => ({ bank, label: `Bank ${bank + 1}` }),
).flatMap(({ bank, label }) =>
  Array.from({ length: 16 }, (_, slot) => ({
    target: { kind: 'slotLaunch', bank, slot } as BindingTarget,
    label: `${label} · Pad ${slot + 1}`,
  })),
)

/** MIDI mapping editor: learn any target (param, macro, pad, action), list
 *  bindings with takeover toggles, import/export JSON. */
export function MidiMappingEditor() {
  const supported = useMidiStore((s) => s.supported)
  const connected = useMidiStore((s) => s.connected)
  const bindings = useMidiStore((s) => s.bindings)
  const learning = useMidiStore((s) => s.learning)
  const error = useMidiStore((s) => s.error)
  const startLearn = useMidiStore((s) => s.startLearn)
  const cancelLearn = useMidiStore((s) => s.cancelLearn)
  const removeBinding = useMidiStore((s) => s.removeBinding)
  const setBindingTakeover = useMidiStore((s) => s.setBindingTakeover)
  const exportJson = useMidiStore((s) => s.exportJson)
  const importJson = useMidiStore((s) => s.importJson)
  const clearError = useMidiStore((s) => s.clearError)
  const importInput = useRef<HTMLInputElement>(null)

  if (!supported) return null

  const paramTargets: readonly { target: BindingTarget; label: string }[] = PARAMS
    .filter((p) => p.group !== 'auto')
    .map((p) => ({ target: { kind: 'param', id: p.id }, label: p.label }))
  const macroTargets: readonly { target: BindingTarget; label: string }[] = Array.from(
    { length: 8 }, (_, i) => ({ target: { kind: 'macro', index: i }, label: `Macro ${i + 1}` }),
  )

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > MAX_IMPORT_BYTES) {
      importJson('[]') // surface via error path below
      useMidiStore.setState({ error: 'Mapping file is too large' })
      return
    }
    try {
      importJson(await file.text())
    } catch (e) {
      useMidiStore.setState({ error: e instanceof Error ? e.message : String(e) })
    }
  }

  const exportFile = () => {
    const url = URL.createObjectURL(new Blob([exportJson()], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'vj-midi-bindings.json'
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const targetPicker = (id: string, targets: readonly { target: BindingTarget; label: string }[], onPick: (t: BindingTarget) => void) => (
    <select
      aria-label={id}
      defaultValue=""
      onChange={(e) => {
        const entry = targets.find((t) => describeTarget(t.target) === e.target.value || t.label === e.target.value)
        if (entry) onPick(entry.target)
        e.target.value = ''
      }}
    >
      <option value="" disabled>Learn…</option>
      {targets.map((t) => <option key={t.label} value={t.label}>{t.label}</option>)}
    </select>
  )

  return (
    <details className="midi-editor">
      <summary>MIDI — {bindings.length} bindings{connected.length > 0 ? ` · ${connected.length} device${connected.length > 1 ? 's' : ''}` : ''}</summary>
      {learning && (
        <div className="learn-hint" role="status">
          Learn “{learning.label}” — move a control… <button onClick={cancelLearn}>Cancel</button>
        </div>
      )}
      <div className="scene-actions">
        {targetPicker('Learn a parameter', paramTargets, (t) => startLearn(t, paramTargets.find((x) => x.target === t)?.label ?? ''))}
        {targetPicker('Learn a macro', macroTargets, (t) => startLearn(t, macroTargets.find((x) => x.target === t)?.label ?? ''))}
        {targetPicker('Learn an action', ACTION_TARGETS, (t) => startLearn(t, ACTION_TARGETS.find((x) => x.target === t)?.label ?? ''))}
      </div>
      <details className="midi-pads">
        <summary>Learn a pad ({PAD_TARGETS.length} pads)</summary>
        {targetPicker('Learn a pad', PAD_TARGETS, (t) => startLearn(t, PAD_TARGETS.find((x) => x.target === t)?.label ?? ''))}
      </details>
      {error && <div className="error" role="alert">{error} <button onClick={clearError}>Dismiss</button></div>}
      <ul className="binding-list">
        {bindings.map((b) => (
          <li key={b.id} className="binding-row">
            <span className="binding-message" title={b.deviceName ?? 'any device'}>
              {b.deviceName ?? 'any'} · {b.message.type.toUpperCase()} {b.message.channel}/{b.message.number}
            </span>
            <span className="binding-target">{describeTarget(b.target)}</span>
            <span className="binding-mode">{b.mode}</span>
            <button
              title={b.takeover === 'pickup' ? 'Pickup: knob must reach the current value first' : 'Jump: knob writes immediately'}
              onClick={() => setBindingTakeover(b.id, b.takeover === 'pickup' ? 'jump' : 'pickup')}
            >{b.takeover}</button>
            <button title="Remove binding" onClick={() => removeBinding(b.id)}>×</button>
          </li>
        ))}
        {bindings.length === 0 && <li className="scene-empty">No bindings yet — learn one above. Legacy v1 mappings migrated automatically.</li>}
      </ul>
      <div className="scene-actions">
        <button onClick={exportFile}>Export</button>
        <button onClick={() => importInput.current?.click()}>Import</button>
        <input ref={importInput} type="file" accept=".json,application/json" hidden aria-label="Import MIDI bindings JSON" onChange={importFile} />
      </div>
      <small className="scene-help">
        Note-off never re-fires a trigger. Absolute knobs use pickup (move to the current value to capture).
        Continuous scene params only: {CONTINUOUS_SCENE_PARAMS.length} available for macros.
      </small>
    </details>
  )
}
