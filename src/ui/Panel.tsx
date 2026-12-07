import { useEffect, useState } from 'react'
import { PARAMS, type ParamGroup } from '../control/params'
import { ParamSlider } from './ParamSlider'
import { audioEngine } from '../audio/engine'
import { useMidiStore } from '../midi/midi'
import { handleKey, handleKeyUp } from '../control/keyboard'
import { recorder, type RecFormat } from '../recorder'
import { transport } from '../control/transport'
import { SceneLibrary } from './SceneLibrary'
import { WorldEditor } from './WorldEditor'
import { VariationTray } from './VariationTray'
import { PerformancePanel } from './PerformancePanel'
import { SceneGrid } from './SceneGrid'
import { MacroControls } from './MacroControls'
import { MidiMappingEditor } from './MidiMappingEditor'
import { AutomationEditor } from './AutomationEditor'
import { AssetBrowser } from './AssetBrowser'
import { QualityControls } from './QualityControls'

const GROUPS: ParamGroup[] = ['machine', 'effects', 'camera', 'audio', 'auto', 'punch', 'hud', 'background']

const TOGGLE_KEYS: Readonly<Record<string, boolean>> = {
  h: true, f: true, ' ': true, g: true, b: true, e: true, p: true, t: true,
}

function isEditingText(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest('textarea, select, [contenteditable]:not([contenteditable="false"])')) return true
  return target instanceof HTMLInputElement && target.type !== 'range'
}

/** Transport readout. Owns its own 5 Hz refresh: the tick used to live in
 *  Panel and re-rendered the ENTIRE panel tree (library list, pads, editors)
 *  five times a second, competing with the render loop for main-thread time. */
function TransportRow() {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 200)
    return () => window.clearInterval(id)
  }, [])
  const status = transport.status()
  return (
    <div className="rec-row" data-tick={tick}>
      <button
        className="tap-btn"
        title="Tap tempo (median of recent taps)"
        onClick={() => { transport.tap(); setTick((n) => n + 1) }}
      >Tap</button>
      <span className="transport-readout" title="Transport: BPM · source · status">
        {Math.round(status.bpm)} BPM · {status.source}{status.source === 'midi' ? ` · ${status.syncStatus}` : ''}
      </span>
      <button
        title={status.running ? 'Stop (holds beat position)' : 'Start from beat 0'}
        onClick={() => { if (transport.status().running) transport.stop(); else transport.start(); setTick((n) => n + 1) }}
      >{status.running ? '■' : '▶'}</button>
    </div>
  )
}

/** Control overlay: audio source, recording, group tabs, param sliders, keys. */
export function Panel() {
  const [visible, setVisible] = useState(true)
  const [tab, setTab] = useState<ParamGroup>('machine')
  const [source, setSource] = useState('none')
  const [error, setError] = useState<string | null>(null)
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState<string | undefined>(undefined)
  const [recording, setRecording] = useState(false)
  const [transcoding, setTranscoding] = useState(false)
  const [format, setFormat] = useState<RecFormat>('webm')
  const midiSupported = useMidiStore((s) => s.supported)
  const learning = useMidiStore((s) => s.learning)

  // Enumerate inputs on mount. Labels stay empty until the first startMic
  // grants permission, so show a positional placeholder until then.
  useEffect(() => {
    audioEngine.listInputs().then(setInputs).catch(() => {})
  }, [])

  // Pick a device -> start mic with it (this is the user gesture that triggers
  // the permission prompt the first time), then refresh so labels fill in.
  const selectInput = async (id: string | undefined) => {
    try {
      setError(null)
      await audioEngine.startMic(id)
      const devs = await audioEngine.listInputs()
      setInputs(devs)
      setDeviceId(id)
      setSource(devs.find((d) => d.deviceId === id)?.label ?? 'default input')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const onDeviceChange = (v: string) => {
    if (v === 'demo') {
      setError(null)
      audioEngine.startDemo(() => transport.status().bpm).then(
        () => { setSource('demo beat'); setDeviceId(undefined) },
        (e: Error) => setError(e.message),
      )
      return
    }
    if (v === 'off') {
      audioEngine.stop()
      setSource('none')
      setDeviceId(undefined)
      setError(null)
    } else {
      void selectInput(v === '' ? undefined : v)
    }
  }

  const selectValue = audioEngine.source === 'demo' ? 'demo' : audioEngine.source !== 'mic' ? 'off' : deviceId ?? ''

  const toggleRec = async () => {
    const canvas = document.querySelector('canvas')
    if (!canvas) return
    if (recorder.recording) {
      recorder.stop(setRecording)
      return
    }
    try {
      setError(null)
      await recorder.start({
        canvas,
        audioStream: audioEngine.getAudioStream(),
        format,
        fps: 60,
        onStateChange: setRecording,
        onTranscode: setTranscoding,
        onError: setError,
      })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey || isEditingText(e.target)) return
      if (e.key === ' ' && e.target instanceof Element && e.target.closest('button, summary, a[href]')) return
      if (e.repeat && TOGGLE_KEYS[e.key]) { e.preventDefault(); return }
      if (e.key === 'h') { e.preventDefault(); setVisible((v) => !v); return }
      if (e.key === 'f') { e.preventDefault(); void document.documentElement.requestFullscreen().catch(() => {}); return }
      if (handleKey(e.key)) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    const onKeyUp = (e: KeyboardEvent) => {
      // Releasing a hold must work even when focus or modifier keys changed.
      if (e.code === 'KeyO' || e.key.toLowerCase() === 'o') handleKeyUp('o')
    }
    const releaseHold = () => { handleKeyUp('o') }
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', releaseHold)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', releaseHold)
      releaseHold()
    }
  }, [])

  if (!visible) return null
  return (
    <div className="panel">
      <div className="panel-header">
        <strong>VJ</strong>
        <select
          className="device-select"
          value={selectValue}
          onChange={(e) => onDeviceChange(e.target.value)}
          title="Audio input device (select to start)"
          aria-label="Audio input device"
        >
          <option value="off">— input off —</option>
          <option value="demo">Demo beat (tempo)</option>
          <option value="">Default input</option>
          {inputs.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || `Input ${i + 1}`}
            </option>
          ))}
        </select>
        <label className="file-btn">
          File
          <input
            type="file"
            accept="audio/*"
            className="sr-only"
            aria-label="Load audio file"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) audioEngine.playFile(f).then(() => setSource(f.name), (e2) => setError(e2.message))
            }}
          />
        </label>
        <span className="source">{source}</span>
      </div>
      <TransportRow />
      <div className="rec-row">
        <button className={recording ? 'rec-btn rec-on' : 'rec-btn'} onClick={toggleRec}>
          {recording ? '● STOP' : '● REC'}
        </button>
        <select
          className="device-select"
          value={format}
          onChange={(e) => setFormat(e.target.value as RecFormat)}
          disabled={recording}
          title="Recording format"
          aria-label="Recording format"
        >
          <option value="webm">WebM</option>
          <option value="mp4">MP4</option>
        </select>
        <span className="rec-hint">{transcoding ? 'transcoding to MP4…' : recording ? 'recording 60fps…' : '60fps · canvas res'}</span>
      </div>
      <QualityControls />
      {error && <div className="error">{error}</div>}
      {learning && <div className="learn-hint">Move a MIDI control to assign…</div>}
      <PerformancePanel />
      <SceneGrid />
      <MacroControls />
      <MidiMappingEditor />
      <AutomationEditor />
      <SceneLibrary />
      <WorldEditor />
      <AssetBrowser />
      <VariationTray />
      <div className="tabs">
        {GROUPS.map((g) => (
          <button key={g} className={tab === g ? 'active' : ''} onClick={() => setTab(g)}>
            {g}
          </button>
        ))}
      </div>
      <div className="params">
        {PARAMS.filter((p) => p.group === tab).map((p) => (
          <ParamSlider key={p.id} id={p.id} />
        ))}
      </div>
      {!midiSupported && <div className="hint">Web MIDI not supported in this browser</div>}
      <div className="hint">H: hide UI / F: fullscreen / Space: AUTO / R: regenerate / G,B,E: effects / P / Shift+P: pattern / T: HUD / O: punch (hold) / 1-9: pads / [ ]: bank</div>
    </div>
  )
}
