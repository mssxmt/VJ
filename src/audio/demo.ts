// Built-in demo beat: a small Web Audio drum machine + bass so scenes can be
// auditioned (and their reactivity judged) without a mic or a track. It
// follows the transport BPM and varies over a 4-bar phrase so onsets, band
// energy and highs all move like real music. Classic lookahead scheduler:
// a 25 ms timer queues 16th notes slightly ahead on the audio clock.

const LOOKAHEAD_S = 0.12
const TICK_MS = 25
const BASS_NOTES = [36, 36, 39, 41, 43, 36, 46, 43] // C minor pentatonic-ish (MIDI)

function midiHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12)
}

export interface DemoBeat {
  stop(): void
}

export function startDemoBeat(ctx: AudioContext, out: AudioNode, bpm: () => number): DemoBeat {
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

  const master = ctx.createGain()
  master.gain.value = 0.55
  master.connect(out)

  let step = 0
  let nextTime = ctx.currentTime + 0.05

  const env = (g: GainNode, t: number, peak: number, decay: number) => {
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay)
  }

  const kick = (t: number, vel: number) => {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.setValueAtTime(150, t)
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12)
    env(g, t, vel, 0.42)
    o.connect(g).connect(master)
    o.start(t)
    o.stop(t + 0.45)
  }

  const noiseHit = (t: number, vel: number, decay: number, type: BiquadFilterType, freq: number) => {
    const src = ctx.createBufferSource()
    src.buffer = noise
    const f = ctx.createBiquadFilter()
    f.type = type
    f.frequency.value = freq
    const g = ctx.createGain()
    env(g, t, vel, decay)
    src.connect(f).connect(g).connect(master)
    src.start(t, Math.random() * 0.5)
    src.stop(t + decay + 0.02)
  }

  const bass = (t: number, note: number, len: number) => {
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.value = midiHz(note)
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.setValueAtTime(900, t)
    f.frequency.exponentialRampToValueAtTime(140, t + len)
    const g = ctx.createGain()
    env(g, t, 0.28, len)
    o.connect(f).connect(g).connect(master)
    o.start(t)
    o.stop(t + len + 0.02)
  }

  const zap = (t: number) => {
    const o = ctx.createOscillator()
    o.type = 'square'
    o.frequency.setValueAtTime(5200, t)
    o.frequency.exponentialRampToValueAtTime(1800, t + 0.08)
    const g = ctx.createGain()
    env(g, t, 0.07, 0.09)
    o.connect(g).connect(master)
    o.start(t)
    o.stop(t + 0.1)
  }

  const schedule = (s: number, t: number, sixteenth: number) => {
    const inBar = s % 16
    const bar = Math.floor(s / 16) % 4
    const fill = bar === 3
    // Kick: four on the floor, a syncopated ghost in the phrase's last bar.
    if (inBar % 4 === 0 || (fill && inBar === 14)) kick(t, inBar === 0 ? 0.95 : 0.8)
    // Clap / snare on 2 and 4.
    if (inBar === 4 || inBar === 12) noiseHit(t, 0.5, 0.18, 'bandpass', 1800)
    // Hats: closed 16ths with accents, an open hat on the off-beat.
    if (inBar % 4 === 2) noiseHit(t, 0.32, 0.22, 'highpass', 7000)
    else noiseHit(t, inBar % 2 === 0 ? 0.12 : 0.06, 0.035, 'highpass', 9000)
    // Bass: a short pattern that walks the phrase.
    if (inBar === 0 || inBar === 3 || inBar === 6 || inBar === 10) {
      bass(t, BASS_NOTES[(bar * 2 + (inBar >> 2)) % BASS_NOTES.length], sixteenth * 2.2)
    }
    // High zaps: sparse, more in the fill bar — they fire the EMP beam.
    if ((fill && inBar % 3 === 1) || (bar === 1 && inBar === 15)) zap(t)
  }

  const timer = window.setInterval(() => {
    const sixteenth = 60 / Math.max(40, Math.min(240, bpm())) / 4
    // A suspended/backgrounded context must not queue a burst on resume.
    if (nextTime < ctx.currentTime - 0.2) nextTime = ctx.currentTime + 0.02
    while (nextTime < ctx.currentTime + LOOKAHEAD_S) {
      schedule(step, nextTime, sixteenth)
      nextTime += sixteenth
      step++
    }
  }, TICK_MS)

  return {
    stop() {
      window.clearInterval(timer)
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.02)
      window.setTimeout(() => master.disconnect(), 200)
    },
  }
}
