// MIDI mapping v2: bindings bind a physical control (device + message) to a
// typed target with an explicit behavior. Replaces the v1 {controlKey:
// paramId} map; v1 data migrates once on first load (the old localStorage
// key is kept untouched as a backup).

export interface MidiMessageKey {
  type: 'cc' | 'note'
  channel: number
  number: number
}

export type BindingTarget =
  | { kind: 'param'; id: string }
  | { kind: 'macro'; index: number }
  | { kind: 'slotLaunch'; bank: number; slot: number }
  | { kind: 'sceneNext' }
  | { kind: 'scenePrevious' }
  | { kind: 'bankNext' }
  | { kind: 'bankPrevious' }
  | { kind: 'crossfade' }
  | { kind: 'blackout' }
  | { kind: 'transportTap' }
  | { kind: 'transportStart' }
  | { kind: 'transportStop' }
  | { kind: 'punchHold' }

export type BindingMode = 'absolute' | 'toggle' | 'momentary'
export type BindingTakeover = 'pickup' | 'jump'

export interface MidiBinding {
  id: string
  /** MIDI input id; null = any device (legacy-migrated bindings). */
  deviceId: string | null
  /** Display name captured at learn time (ids can churn between sessions). */
  deviceName: string | null
  message: MidiMessageKey
  target: BindingTarget
  mode: BindingMode
  takeover: BindingTakeover
}

export interface MidiMsg {
  type: 'cc' | 'note'
  channel: number
  controller?: number
  note?: number
  value01: number
}

export type MidiRealtime = 'clock' | 'start' | 'continue' | 'stop'

/** Parse 1-byte realtime messages and 3-byte Song Position Pointer.
 *  Realtime must be handled BEFORE the >=3-byte control path — they are a
 *  single status byte. Returns null for everything else (non-transport). */
export function parseRealtime(data: Uint8Array): MidiRealtime | { spp: number } | null {
  if (data.length === 1) {
    if (data[0] === 0xf8) return 'clock'
    if (data[0] === 0xfa) return 'start'
    if (data[0] === 0xfb) return 'continue'
    if (data[0] === 0xfc) return 'stop'
    return null
  }
  if (data.length === 3 && data[0] === 0xf2) return { spp: (data[2] << 7) | data[1] }
  return null
}

/** Parse a raw MIDI message into a normalized control event, or null if irrelevant. */
export function parseMidiMessage(data: Uint8Array): MidiMsg | null {
  if (data.length < 3) return null
  const status = data[0] & 0xf0
  const channel = data[0] & 0x0f
  if (status === 0xb0) return { type: 'cc', channel, controller: data[1], value01: data[2] / 127 }
  // Note Off: explicit 0x80, or 0x90 with velocity 0 (running status convention)
  if (status === 0x80 || (status === 0x90 && data[2] === 0)) {
    return { type: 'note', channel, note: data[1], value01: 0 }
  }
  if (status === 0x90) {
    return { type: 'note', channel, note: data[1], value01: data[2] / 127 }
  }
  return null
}

/** Stable key identifying a physical control, e.g. "cc:0:7" or "note:1:60". */
export function mappingKey(msg: MidiMsg | MidiMessageKey): string {
  const number = msg.type === 'cc' ? (msg as MidiMsg).controller ?? (msg as MidiMessageKey).number : (msg as MidiMsg).note ?? (msg as MidiMessageKey).number
  return `${msg.type}:${msg.channel}:${number}`
}

// --- v2 persistence ---------------------------------------------------------

const V2_KEYS: Record<string, true> = {
  id: true, deviceId: true, deviceName: true, message: true,
  target: true, mode: true, takeover: true,
}
const MESSAGE_KEYS: Record<string, true> = { type: true, channel: true, number: true }
const MODES: Record<string, true> = { absolute: true, toggle: true, momentary: true }
const TAKEOVERS: Record<string, true> = { pickup: true, jump: true }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseTarget(value: unknown): BindingTarget {
  if (!isObject(value) || typeof value.kind !== 'string') throw new Error('Binding target must be an object with a kind')
  switch (value.kind) {
    case 'param':
      if (typeof value.id !== 'string') throw new Error('param target needs a string id')
      return { kind: 'param', id: value.id }
    case 'macro': {
      if (typeof value.index !== 'number' || !Number.isInteger(value.index) || value.index < 0 || value.index > 7) {
        throw new Error('macro target index must be 0..7')
      }
      return { kind: 'macro', index: value.index }
    }
    case 'slotLaunch': {
      if (typeof value.bank !== 'number' || typeof value.slot !== 'number'
        || !Number.isInteger(value.bank) || !Number.isInteger(value.slot)
        || value.bank < 0 || value.bank > 15 || value.slot < 0 || value.slot > 15) {
        throw new Error('slotLaunch target needs integer bank/slot 0..15')
      }
      return { kind: 'slotLaunch', bank: value.bank, slot: value.slot }
    }
    case 'sceneNext':
    case 'scenePrevious':
    case 'bankNext':
    case 'bankPrevious':
    case 'crossfade':
    case 'blackout':
    case 'transportTap':
    case 'transportStart':
    case 'transportStop':
    case 'punchHold':
      return { kind: value.kind }
    default:
      throw new Error(`Unknown binding target kind: ${String(value.kind)}`)
  }
}

function parseBinding(value: unknown): MidiBinding {
  if (!isObject(value)) throw new Error('Binding must be an object')
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(V2_KEYS, key)) throw new Error(`Binding contains an unknown field: ${key}`)
  }
  for (const key of Object.keys(V2_KEYS)) {
    if (!Object.hasOwn(value, key)) throw new Error(`Binding.${key} is required`)
  }
  const message = value.message
  if (!isObject(message)) throw new Error('Binding.message must be an object')
  const msgChannel = message.channel
  const msgNumber = message.number
  for (const key of Object.keys(message)) {
    if (!Object.hasOwn(MESSAGE_KEYS, key)) throw new Error(`Binding.message contains an unknown field: ${key}`)
  }
  if (message.type !== 'cc' && message.type !== 'note') throw new Error('Binding.message.type must be cc or note')
  if (typeof msgChannel !== 'number' || !Number.isInteger(msgChannel) || msgChannel < 0 || msgChannel > 15) throw new Error('Binding.message.channel must be 0..15')
  if (typeof msgNumber !== 'number' || !Number.isInteger(msgNumber) || msgNumber < 0 || msgNumber > 127) throw new Error('Binding.message.number must be 0..127')
  if (typeof value.deviceId !== 'string' && value.deviceId !== null) throw new Error('Binding.deviceId must be a string or null')
  if (typeof value.deviceName !== 'string' && value.deviceName !== null) throw new Error('Binding.deviceName must be a string or null')
  if (typeof value.id !== 'string' || value.id.length === 0) throw new Error('Binding.id must be a non-empty string')
  if (typeof value.mode !== 'string' || !MODES[value.mode]) throw new Error('Binding.mode must be absolute, toggle or momentary')
  if (typeof value.takeover !== 'string' || !TAKEOVERS[value.takeover]) throw new Error('Binding.takeover must be pickup or jump')
  return {
    id: value.id,
    deviceId: value.deviceId as string | null,
    deviceName: value.deviceName as string | null,
    message: { type: message.type, channel: msgChannel, number: msgNumber },
    target: parseTarget(value.target),
    mode: value.mode as MidiBinding['mode'],
    takeover: value.takeover as MidiBinding['takeover'],
  }
}

export function parseBindings(json: string): MidiBinding[] {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error('MIDI bindings file is not valid JSON')
  }
  if (!Array.isArray(raw)) throw new Error('MIDI bindings must be an array')
  return raw.map(parseBinding)
}

export function serializeBindings(bindings: readonly MidiBinding[]): string {
  return JSON.stringify(bindings)
}

// --- v1 migration -----------------------------------------------------------

const V1_TOGGLE_PARAMS: Record<string, true> = {
  'machine.pattern': true, 'effects.kickRings': true, 'effects.kickParticles': true,
  'effects.kickFlash': true, 'effects.empBeam': true, 'hud.visible': true,
  'hud.recBurnIn': true, 'auto.master': true, 'auto.machine': true,
  'auto.effects': true, 'auto.camera': true,
}

/** Migrate a v1 localStorage map ({controlKey: paramId}) to v2 bindings.
 *  v1 had no device identity, so bindings become any-device. */
export function migrateLegacyMappings(json: string): MidiBinding[] {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return []
  }
  if (!isObject(raw)) return []
  const bindings: MidiBinding[] = []
  let seq = 0
  for (const [controlKey, paramId] of Object.entries(raw)) {
    const match = /^(cc|note):(\d+):(\d+)$/.exec(controlKey)
    if (!match || typeof paramId !== 'string') continue
    const mode: BindingMode = paramId === 'punch.trigger'
      ? 'momentary'
      : V1_TOGGLE_PARAMS[paramId] === true
        ? 'toggle'
        : 'absolute'
    bindings.push({
      id: `legacy-${seq++}`,
      deviceId: null,
      deviceName: null,
      message: {
        type: match[1] as 'cc' | 'note',
        channel: Number(match[2]),
        number: Number(match[3]),
      },
      target: { kind: 'param', id: paramId },
      mode,
      takeover: 'pickup',
    })
  }
  return bindings
}

/** Human label for a target (mapping editor rows). */
export function describeTarget(target: BindingTarget): string {
  switch (target.kind) {
    case 'param': return `Param ${target.id}`
    case 'macro': return `Macro ${target.index + 1}`
    case 'slotLaunch': return `Pad B${target.bank + 1}/${target.slot + 1}`
    case 'sceneNext': return 'Next scene'
    case 'scenePrevious': return 'Previous scene'
    case 'bankNext': return 'Next bank'
    case 'bankPrevious': return 'Previous bank'
    case 'crossfade': return 'Crossfader'
    case 'blackout': return 'Blackout'
    case 'transportTap': return 'Tap tempo'
    case 'transportStart': return 'Transport start'
    case 'transportStop': return 'Transport stop'
    case 'punchHold': return 'Punch hold'
  }
}
