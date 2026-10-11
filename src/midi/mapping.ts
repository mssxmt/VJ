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
export function mappingKey(msg: MidiMsg): string {
  return msg.type === 'cc' ? `cc:${msg.channel}:${msg.controller}` : `note:${msg.channel}:${msg.note}`
}

export function serializeMappings(m: Map<string, string>): string {
  return JSON.stringify(Object.fromEntries(m))
}

export function deserializeMappings(json: string): Map<string, string> {
  try {
    return new Map(Object.entries(JSON.parse(json) as Record<string, string>))
  } catch {
    return new Map()
  }
}
