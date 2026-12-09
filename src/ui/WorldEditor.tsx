import { useSceneStore } from '../scenes/store'
import { useLookStore } from '../scenes/look'
import { SECONDARY_LAYER_KINDS } from '../visuals/registry'
import type { SecondaryLayer, SecondaryLayerKind } from '../scenes/types'

const KIND_LIST = Object.keys(SECONDARY_LAYER_KINDS) as SecondaryLayerKind[]

function colorInput(label: string, value: string, onChange: (hex: string) => void, disabled: boolean) {
  return (
    <label className="scene-check" title={`${label} (Draft — Preview to see)`}>
      <input
        type="color"
        aria-label={`Draft ${label}`}
        value={value}
        disabled={disabled}
        onFocus={useSceneStore.getState().beginEdit}
        onBlur={useSceneStore.getState().endEdit}
        onChange={(e) => onChange(e.target.value)}
      />
      {label}
    </label>
  )
}

function numberInput(label: string, value: number, step: number, onChange: (v: number) => void, disabled: boolean) {
  return (
    <label className="world-number" title={`${label} (Draft — Preview to see)`}>
      <span>{label}</span>
      <input
        type="number"
        aria-label={`Draft ${label}`}
        value={value}
        step={step}
        disabled={disabled}
        onFocus={useSceneStore.getState().beginEdit}
        onBlur={useSceneStore.getState().endEdit}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  )
}

function LayerEditor({ layer, disabled }: { layer: SecondaryLayer; disabled: boolean }) {
  const store = useSceneStore()
  const def = SECONDARY_LAYER_KINDS[layer.kind]
  return (
    <div className="world-layer">
      <div className="scene-toolbar">
        <select
          aria-label={`Layer kind (${def.label})`}
          value={layer.kind}
          disabled={disabled}
          onChange={(e) => store.updateDraftLayer(layer.id, { kind: e.target.value as SecondaryLayerKind })}
        >
          {KIND_LIST.map((kind) => <option key={kind} value={kind}>{SECONDARY_LAYER_KINDS[kind].label}</option>)}
        </select>
        <label className="scene-check">
          <input type="checkbox" checked={layer.enabled} disabled={disabled} onChange={(e) => store.updateDraftLayer(layer.id, { enabled: e.target.checked })} />
          On
        </label>
        <label className="scene-check">
          <input
            type="checkbox"
            checked={layer.material === 'wire'}
            disabled={disabled}
            onChange={(e) => store.updateDraftLayer(layer.id, { material: e.target.checked ? 'wire' : 'chrome' })}
          />
          Wire
        </label>
        <button disabled={disabled} onClick={() => store.removeDraftLayer(layer.id)}>Remove</button>
      </div>
      <div className="world-params">
        <label className="world-number">
          <span>Seed</span>
          <input
            type="number"
            aria-label={`Layer seed (${def.label})`}
            value={layer.seed}
            min={0}
            max={9999}
            step={1}
            disabled={disabled}
            onFocus={store.beginEdit}
            onBlur={store.endEdit}
            onChange={(e) => store.updateDraftLayer(layer.id, { seed: Math.min(9999, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
          />
        </label>
        {def.params.map((param) => (
          <label key={param.id} className="world-number" title={param.label}>
            <span>{param.label}</span>
            <input
              type="range"
              aria-label={`Draft ${def.label} ${param.label}`}
              min={param.min}
              max={param.max}
              step={param.step ?? (param.max - param.min) / 100}
              value={layer.params[param.id]}
              disabled={disabled}
              onFocus={store.beginEdit}
              onBlur={store.endEdit}
              onChange={(e) => store.setDraftLayerParam(layer.id, param.id, Number(e.target.value))}
            />
          </label>
        ))}
      </div>
      <div className="world-params">
        {(['position', 'rotation', 'scale'] as const).map((field) => (
          <div key={field} className="world-vec">
            {numberInput(`${field} x`, layer[field][0], field === 'rotation' ? 0.1 : 0.1, (v) => {
              const next = [...layer[field]] as SecondaryLayer[typeof field]
              next[0] = v
              store.updateDraftLayer(layer.id, { [field]: next } as Partial<SecondaryLayer>)
            }, disabled)}
            {numberInput(`${field} y`, layer[field][1], 0.1, (v) => {
              const next = [...layer[field]] as SecondaryLayer[typeof field]
              next[1] = v
              store.updateDraftLayer(layer.id, { [field]: next } as Partial<SecondaryLayer>)
            }, disabled)}
            {numberInput(`${field} z`, layer[field][2], 0.1, (v) => {
              const next = [...layer[field]] as SecondaryLayer[typeof field]
              next[2] = v
              store.updateDraftLayer(layer.id, { [field]: next } as Partial<SecondaryLayer>)
            }, disabled)}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Draft look editor: palette, background colors, lighting, layers 1-2.
 *  Everything writes the Draft — Preview applies it to the program. */
export function WorldEditor() {
  const draft = useSceneStore((s) => s.draft)
  const status = useSceneStore((s) => s.status)
  const busy = useSceneStore((s) => s.busy)
  const pendingRecovery = useSceneStore((s) => s.pendingRecovery)
  const setDraftLook = useSceneStore((s) => s.setDraftLook)
  const addDraftLayer = useSceneStore((s) => s.addDraftLayer)
  const previewDraft = useSceneStore((s) => s.previewDraft)
  const disabled = status !== 'ready' || busy || !!pendingRecovery || !draft
  if (!draft) return null
  const livePreview = useLookStore.getState()

  return (
    <details className="world-editor">
      <summary>World — palette · background · light · layers <small>(Draft)</small></summary>
      <fieldset disabled={disabled}>
        <div className="scene-actions">
          {colorInput('Main', draft.palette.main, (main) => setDraftLook({ palette: { ...draft.palette, main } }), disabled)}
          {colorInput('Accent', draft.palette.accent, (accent) => setDraftLook({ palette: { ...draft.palette, accent } }), disabled)}
          {colorInput('Glow', draft.palette.emission, (emission) => setDraftLook({ palette: { ...draft.palette, emission } }), disabled)}
          {colorInput('BG 1', draft.background.colors[0], (c0) => setDraftLook({ background: { ...draft.background, colors: [c0, draft.background.colors[1]] } }), disabled)}
          {colorInput('BG 2', draft.background.colors[1], (c1) => setDraftLook({ background: { ...draft.background, colors: [draft.background.colors[0], c1] } }), disabled)}
        </div>
        <div className="scene-actions">
          {numberInput('Key', draft.lighting.keyIntensity, 0.1, (keyIntensity) => setDraftLook({ lighting: { ...draft.lighting, keyIntensity } }), disabled)}
          {numberInput('Fill', draft.lighting.fillIntensity, 0.1, (fillIntensity) => setDraftLook({ lighting: { ...draft.lighting, fillIntensity } }), disabled)}
          {numberInput('Amb', draft.lighting.ambient, 0.05, (ambient) => setDraftLook({ lighting: { ...draft.lighting, ambient } }), disabled)}
          {numberInput('Env', draft.lighting.envIntensity, 0.05, (envIntensity) => setDraftLook({ lighting: { ...draft.lighting, envIntensity } }), disabled)}
          {colorInput('Key色', draft.lighting.keyColor, (keyColor) => setDraftLook({ lighting: { ...draft.lighting, keyColor } }), disabled)}
          {colorInput('Fill色', draft.lighting.fillColor, (fillColor) => setDraftLook({ lighting: { ...draft.lighting, fillColor } }), disabled)}
        </div>
        <div className="scene-actions">
          {KIND_LIST.map((kind) => (
            <button key={kind} disabled={disabled || draft.layers.length >= 2} onClick={() => addDraftLayer(kind)}>
              + {SECONDARY_LAYER_KINDS[kind].label}
            </button>
          ))}
          <button disabled={disabled} onClick={previewDraft}>Preview world</button>
        </div>
        {draft.layers.map((layer) => <LayerEditor key={layer.id} layer={layer} disabled={disabled} />)}
        <small className="scene-help">
          Layers and colors are Draft-only: Save stores them, Preview applies to the program (live now: {livePreview.layers.length} layer{livePreview.layers.length === 1 ? '' : 's'}).
        </small>
      </fieldset>
    </details>
  )
}
