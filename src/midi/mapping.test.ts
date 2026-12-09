import { describe, expect, it } from 'vitest'
import {
  migrateLegacyMappings, parseBindings, parseMidiMessage, parseRealtime,
  serializeBindings, describeTarget,
} from './mapping'

describe('MIDI parsing', () => {
  it('parses cc, note-on and note-off (velocity 0)', () => {
    expect(parseMidiMessage(new Uint8Array([0xb0, 7, 64]))).toEqual({ type: 'cc', channel: 0, controller: 7, value01: 64 / 127 })
    expect(parseMidiMessage(new Uint8Array([0x90, 60, 127]))).toEqual({ type: 'note', channel: 0, note: 60, value01: 1 })
    const off = parseMidiMessage(new Uint8Array([0x90, 60, 0]))
    expect(off?.value01).toBe(0)
    expect(parseMidiMessage(new Uint8Array([0xf8]))).toBeNull()
  })

  it('parses realtime transport before the 3-byte path', () => {
    expect(parseRealtime(new Uint8Array([0xf8]))).toBe('clock')
    expect(parseRealtime(new Uint8Array([0xfa]))).toBe('start')
    expect(parseRealtime(new Uint8Array([0xfc]))).toBe('stop')
    expect(parseRealtime(new Uint8Array([0xf2, 0x08, 0x00]))).toEqual({ spp: 8 })
    expect(parseRealtime(new Uint8Array([0x90, 60, 0]))).toBeNull()
  })
})

describe('binding persistence', () => {
  it('round-trips bindings through JSON', () => {
    const bindings: import('./mapping').MidiBinding[] = [{
      id: 'a', deviceId: 'dev-1', deviceName: 'Kontrol',
      message: { type: 'note', channel: 0, number: 36 },
      target: { kind: 'slotLaunch', bank: 0, slot: 0 },
      mode: 'momentary', takeover: 'pickup',
    }]
    const parsed = parseBindings(serializeBindings(bindings))
    expect(parsed).toEqual(bindings)
  })

  it('rejects unknown fields, bad targets and bad modes', () => {
    expect(() => parseBindings('[{"id":"a","deviceId":null,"deviceName":null,"message":{"type":"cc","channel":0,"number":1},"target":{"kind":"param","id":"machine.seed"},"mode":"absolute","takeover":"pickup","extra":1}]')).toThrow(/unknown field/)
    expect(() => parseBindings('[{"id":"a","deviceId":null,"deviceName":null,"message":{"type":"cc","channel":0,"number":1},"target":{"kind":"warp"},"mode":"absolute","takeover":"pickup"}]')).toThrow(/Unknown binding target/)
    expect(() => parseBindings('[{"id":"a","deviceId":null,"deviceName":null,"message":{"type":"cc","channel":0,"number":1},"target":{"kind":"param","id":"x"},"mode":"warp","takeover":"pickup"}]')).toThrow(/mode/)
    expect(() => parseBindings('[{"id":"a","deviceId":null,"deviceName":null,"message":{"type":"cc","channel":0,"number":1},"target":{"kind":"macro","index":9},"mode":"absolute","takeover":"pickup"}]')).toThrow(/0\.\.7/)
  })
})

describe('v1 migration', () => {
  it('converts the legacy controlKey map into any-device bindings with modes', () => {
    const legacy = JSON.stringify({
      'cc:0:7': 'effects.bloom',
      'note:0:36': 'machine.pattern',
      'note:0:37': 'punch.trigger',
      'cc:1:74': 'machine.seed',
    })
    const bindings = migrateLegacyMappings(legacy)
    expect(bindings).toHaveLength(4)
    const bloom = bindings.find((b) => b.message.number === 7)
    expect(bloom?.mode).toBe('absolute')
    expect(bloom?.deviceId).toBeNull()
    const pattern = bindings.find((b) => b.message.type === 'note' && b.message.number === 36)
    expect(pattern?.mode).toBe('toggle')
    const punch = bindings.find((b) => b.message.number === 37)
    expect(punch?.mode).toBe('momentary')
    const corrupt = migrateLegacyMappings('not json')
    expect(corrupt).toEqual([])
  })
})

describe('describeTarget', () => {
  it('labels every target kind', () => {
    expect(describeTarget({ kind: 'slotLaunch', bank: 2, slot: 9 })).toBe('Pad B3/10')
    expect(describeTarget({ kind: 'macro', index: 4 })).toBe('Macro 5')
    expect(describeTarget({ kind: 'transportTap' })).toBe('Tap tempo')
  })
})
