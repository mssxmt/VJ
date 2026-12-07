import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { getParam } from '../control/params'
import { useParamStore } from '../control/store'
import { useMidiStore } from '../midi/midi'
import { useSceneStore } from '../scenes/store'

const EDIT_KEYS: Readonly<Record<string, boolean>> = {
  ArrowUp: true, ArrowDown: true, ArrowLeft: true, ArrowRight: true,
  Home: true, End: true, PageUp: true, PageDown: true, ' ': true,
}

/** MIDI always controls Live, even while this slider edits the Draft. */
export function ParamSlider({ id }: { id: string }) {
  const def = getParam(id)
  const liveValue = useParamStore((state) => state.values[id])
  const setParam = useParamStore((state) => state.setParam)
  const draftMode = useSceneStore((state) => state.controlMode === 'draft') && def.scope !== 'global'
  const draftValue = useSceneStore((state) => state.draft?.values[id])
  const draftUnavailable = useSceneStore((state) => state.status !== 'ready' || state.busy || !!state.pendingRecovery || !state.draft)
  const learningTarget = useMidiStore((state) => state.learning?.target)
  const startLearn = useMidiStore((state) => state.startLearn)
  const mapped = useMidiStore((state) => state.bindings.some((b) => b.target.kind === 'param' && b.target.id === id))
  const editing = useRef(false)
  const value = (draftMode ? draftValue : liveValue) ?? def.default
  const inputId = `param-${id}`
  const disabled = draftMode && draftUnavailable

  const beginEdit = () => {
    if (draftMode && !draftUnavailable && !editing.current) {
      editing.current = true
      useSceneStore.getState().beginEdit()
    }
  }
  const endEdit = () => {
    if (editing.current) {
      editing.current = false
      useSceneStore.getState().endEdit()
    }
  }
  useEffect(() => () => {
    if (editing.current) useSceneStore.getState().endEdit()
  }, [])

  const changeValue = (next: number) => {
    if (draftMode) {
      if (!draftUnavailable) useSceneStore.getState().setDraftParam(id, next)
    } else {
      setParam(id, next)
    }
  }
  const gesture = {
    onPointerDown: (event: PointerEvent<HTMLInputElement>) => {
      beginEdit()
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerUp: endEdit,
    onPointerCancel: endEdit,
    onLostPointerCapture: endEdit,
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (EDIT_KEYS[event.key] && !event.nativeEvent.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey) beginEdit()
    },
    onKeyUp: (event: KeyboardEvent<HTMLInputElement>) => {
      if (EDIT_KEYS[event.key]) endEdit()
    },
    onBlur: endEdit,
  }

  return (
    <div className="param-row" data-scope={def.scope}>
      <label htmlFor={inputId} title={def.scope === 'global' ? 'Global: always changes Live; not saved in scenes' : `${draftMode ? 'Draft' : 'Live'} ${def.scope} control`}>
        {def.label}{def.scope === 'global' && <small className="param-global">Live</small>}
      </label>
      {def.toggle ? (
        <input {...gesture} id={inputId} type="checkbox" disabled={disabled} checked={value > 0.5} onChange={(event) => changeValue(event.target.checked ? 1 : 0)} />
      ) : def.choices ? (
        <select id={inputId} className="param-choice" disabled={disabled} value={Math.round(value)} onChange={(event) => changeValue(Number(event.target.value))}>
          {def.choices.map((label, index) => <option key={label} value={index}>{label}</option>)}
        </select>
      ) : (
        <input
          {...gesture}
          id={inputId}
          type="range"
          disabled={disabled}
          min={def.min}
          max={def.max}
          step={def.step ?? (def.max - def.min) / 200}
          value={value}
          onChange={(event) => changeValue(Number(event.target.value))}
        />
      )}
      <span className="param-value">{def.step === 1 ? value : value.toFixed(2)}</span>
      <button
        className={learningTarget?.kind === 'param' && learningTarget.id === id ? 'midi-learn learning' : mapped ? 'midi-learn mapped' : 'midi-learn'}
        aria-label={`MIDI learn ${def.label} (Live only)`}
        aria-pressed={learningTarget?.kind === 'param' && learningTarget.id === id}
        title="MIDI learn (Live only): click, then move a controller"
        onClick={() => startLearn({ kind: 'param', id }, def.label)}
      >M</button>
    </div>
  )
}
