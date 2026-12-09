import { computeRms, bandLevel, SpectralFlux, spectrumBins } from './features'
import { audioFrame } from './frame'
import { startDemoBeat, type DemoBeat } from './demo'
import { BAND_DEFS } from './bands'
import { effectiveValue } from '../control/store'
import { decayFrame } from './frame'

export type AudioSource = 'mic' | 'file' | 'demo' | 'none'

/**
 * Owns the AudioContext, input source and AnalyserNode.
 * Call update() once per render frame to refresh the shared audioFrame.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private gainNode: GainNode | null = null
  private sourceNode: AudioNode | null = null
  private micStream: MediaStream | null = null
  private fileEl: HTMLAudioElement | null = null
  private demo: DemoBeat | null = null
  private objectUrl: string | null = null
  private flux: SpectralFlux | null = null
  private recDest: MediaStreamAudioDestinationNode | null = null
  private freqData: Float32Array<ArrayBuffer> = new Float32Array(0)
  private timeData: Float32Array<ArrayBuffer> = new Float32Array(0)
  source: AudioSource = 'none'
  /**
   * Monotonic id for in-flight mic requests. Incremented on every disconnect
   * so a slow getUserMedia that is superseded (rapid device switch, or a stop
   * while pending) can be detected and its stream discarded instead of leaked.
   */
  private micStartId = 0

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.analyser = this.ctx.createAnalyser()
      this.analyser.fftSize = 2048
      this.analyser.smoothingTimeConstant = 0.5
      this.gainNode = this.ctx.createGain()
      this.gainNode.connect(this.analyser)
      // Recording tap: mirrors the analyzed signal (mic / line / file) so a
      // MediaRecorder can capture the audio the visuals react to.
      this.recDest = this.ctx.createMediaStreamDestination()
      this.gainNode.connect(this.recDest)
      this.freqData = new Float32Array(this.analyser.frequencyBinCount)
      this.timeData = new Float32Array(this.analyser.fftSize)
      this.flux = new SpectralFlux(this.analyser.frequencyBinCount)
    }
    return this.ctx
  }

  private disconnectSource(): void {
    // Invalidate any in-flight mic request so its later resolution is discarded.
    this.micStartId++
    this.sourceNode?.disconnect()
    this.sourceNode = null
    this.micStream?.getTracks().forEach((t) => t.stop())
    this.micStream = null
    this.currentDeviceId = undefined
    if (this.fileEl) {
      this.fileEl.pause()
      this.fileEl = null
    }
    this.demo?.stop()
    this.demo = null
    // Revoke the blob URL so repeated file loads don't leak object URLs.
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl)
      this.objectUrl = null
    }
    this.flux?.reset()
    // Reset the gain graph so re-entry can't stack a second gain→destination
    // edge (which would double the monitor level on each new file).
    this.gainNode?.disconnect()
    if (this.analyser && this.gainNode) this.gainNode.connect(this.analyser)
    // Re-tap the recording destination so recordings keep getting audio
    // after the gain graph is rebuilt on each source switch.
    if (this.recDest && this.gainNode) this.gainNode.connect(this.recDest)
    this.source = 'none'
  }

  /** Currently selected input device id (undefined = system default). */
  currentDeviceId: string | undefined = undefined

  /** Start microphone / line input. Pass a deviceId to pick a specific input. */
  async startMic(deviceId?: string): Promise<void> {
    const ctx = this.ensureContext()
    await ctx.resume()
    this.disconnectSource()
    const startId = this.micStartId
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
    })
    // A newer startMic / a stop superseded this request: release the stream
    // and leave engine state untouched (no leak, no overwrite).
    if (this.micStartId !== startId) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    this.micStream = stream
    this.currentDeviceId = deviceId
    this.sourceNode = ctx.createMediaStreamSource(this.micStream)
    this.sourceNode.connect(this.gainNode!)
    this.source = 'mic'
  }

  /** Enumerate available audio input devices (labels require prior permission). */
  async listInputs(): Promise<MediaDeviceInfo[]> {
    const devices = await navigator.mediaDevices.enumerateDevices()
    return devices.filter((d) => d.kind === 'audioinput')
  }

  /** Audio stream mirroring the analyzed input (for MediaRecorder capture). */
  getAudioStream(): MediaStream {
    return this.recDest?.stream ?? new MediaStream()
  }

  /** Play a local audio file and analyze it (also routed to speakers). */
  async playFile(file: File): Promise<void> {
    const ctx = this.ensureContext()
    await ctx.resume()
    this.disconnectSource()
    this.objectUrl = URL.createObjectURL(file)
    this.fileEl = new Audio(this.objectUrl)
    this.fileEl.loop = true
    const node = ctx.createMediaElementSource(this.fileEl)
    node.connect(this.gainNode!)
    this.gainNode!.connect(ctx.destination) // hear file playback; mic path stays analysis-only
    this.sourceNode = node
    await this.fileEl.play()
    this.source = 'file'
  }

  /** Built-in demo beat at the transport tempo (audible, like file playback). */
  async startDemo(bpm: () => number): Promise<void> {
    const ctx = this.ensureContext()
    await ctx.resume()
    this.disconnectSource()
    this.demo = startDemoBeat(ctx, this.gainNode!, bpm)
    this.gainNode!.connect(ctx.destination)
    this.source = 'demo'
  }

  stop(): void {
    // disconnectSource resets the gain graph and tears down the active source.
    this.disconnectSource()
  }

  private lastTime: number | null = null
  private readonly spectrumScratch = new Float32Array(audioFrame.spectrum.length)
  private lastOnsetId = 0

  /** Refresh the shared audioFrame. Call once per render frame. */
  update(time: number): void {
    if (!this.analyser || !this.ctx || this.source === 'none') {
      // No input: decay features with real elapsed time instead of freezing
      // the last frame — a stale onset=true must never keep firing.
      const dt = this.lastTime === null ? 0 : Math.min(0.1, Math.max(0, time - this.lastTime))
      this.lastTime = time
      if (dt > 0) {
        // ~0.88/frame at 60fps, expressed per second.
        decayFrame(audioFrame, Math.pow(0.88, dt * 60))
      }
      return
    }
    this.lastTime = time
    this.gainNode!.gain.value = effectiveValue('audio.gain')
    this.analyser.getFloatTimeDomainData(this.timeData)
    this.analyser.getFloatFrequencyData(this.freqData)
    // Convert dB (-100..0) to normalized magnitudes [0,1]
    const mags = this.freqData
    for (let i = 0; i < mags.length; i++) mags[i] = Math.min(1, Math.max(0, (mags[i] + 100) / 100))

    const sr = this.ctx.sampleRate
    const fft = this.analyser.fftSize
    audioFrame.time = time
    audioFrame.rms = computeRms(this.timeData)
    // Smooth-follow band envelopes (fast attack, slow release), per band.
    const follow = (cur: number, target: number) =>
      target > cur ? cur + (target - cur) * 0.6 : cur + (target - cur) * 0.15
    const bands = audioFrame.bands
    for (let i = 0; i < BAND_DEFS.length; i++) {
      const def = BAND_DEFS[i]
      bands[i] = follow(bands[i], bandLevel(mags, sr, fft, def.fromHz, def.toHz))
    }
    spectrumBins(mags, sr, fft, this.spectrumScratch)
    const spectrum = audioFrame.spectrum
    for (let i = 0; i < spectrum.length; i++) spectrum[i] = follow(spectrum[i], this.spectrumScratch[i])

    const { onset } = this.flux!.update(mags, effectiveValue('audio.onsetSense'))
    audioFrame.onset = onset
    if (onset) {
      audioFrame.onsetId = ++this.lastOnsetId
      audioFrame.onsetEnv = 1
    } else {
      audioFrame.onsetEnv *= 0.88
    }
  }
}

export const audioEngine = new AudioEngine()
