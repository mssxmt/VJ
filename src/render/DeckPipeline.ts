// Per-deck rendering pipeline: renders one deck's scene/camera through its
// own postprocessing chain into a HalfFloat buffer, mirroring the pass
// layout of the former react Effects chain:
//   [Bloom, Fisheye, AGX] | [ChromaticAberration] | [HUD, Glitch, Scanline, Grain]
// The result texture is the compositor's input. Because every deck runs the
// identical chain, mix 0/1 at the compositor is pixel-identical to the old
// single-deck output (same brightness contract).
import * as THREE from 'three'
import {
  BloomEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  GlitchEffect,
  RenderPass,
  ScanlineEffect,
  ToneMappingEffect,
  ToneMappingMode,
  GlitchMode,
} from 'postprocessing'
import { FisheyeEffectImpl } from '../effects/FisheyeEffect'
import { GrainVignetteEffectImpl } from '../effects/GrainVignetteEffect'
import { HudOverlayEffectImpl } from '../effects/HudOverlayEffect'
import { audioFrame } from '../audio/frame'
import { HIGH_BAND } from '../audio/bands'
import type { DeckRuntime } from './DeckContext'

export class DeckPipeline {
  readonly composer: EffectComposer
  private readonly bloom: BloomEffect
  private readonly chroma: ChromaticAberrationEffect
  private readonly glitch: GlitchEffect
  private readonly scan: ScanlineEffect
  private readonly fisheye: FisheyeEffectImpl
  private readonly grain: GrainVignetteEffectImpl
  private readonly hud: HudOverlayEffectImpl
  private disposed = false

  constructor(
    gl: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    this.composer = new EffectComposer(gl, {
      frameBufferType: THREE.HalfFloatType,
      // Samples are set by resize() from the pixel budget (quality.ts): two
      // decks must not double a 4K MSAA cost blindly.
      multisampling: 0,
    })
    this.composer.addPass(new RenderPass(scene, camera))
    this.bloom = new BloomEffect({ luminanceThreshold: 0.4, mipmapBlur: true, intensity: 0.7 })
    this.fisheye = new FisheyeEffectImpl({})
    const agx = new ToneMappingEffect({ mode: ToneMappingMode.AGX })
    this.chroma = new ChromaticAberrationEffect({ radialModulation: false, modulationOffset: 0 })
    this.hud = new HudOverlayEffectImpl()
    this.glitch = new GlitchEffect({})
    this.glitch.mode = GlitchMode.DISABLED
    this.scan = new ScanlineEffect({ density: 1.5 })
    this.grain = new GrainVignetteEffectImpl({})
    // Pass grouping mirrors the react chain: CA (convolution) standalone so
    // its UV shift cannot hit the HUD, and the HUD shares the last pass so
    // it degrades WITH the image (glitch distortion applies pass-wide).
    this.composer.addPass(new EffectPass(camera, this.bloom, this.fisheye, agx))
    this.composer.addPass(new EffectPass(camera, this.chroma))
    this.composer.addPass(new EffectPass(camera, this.hud, this.glitch, this.scan, this.grain))
    // Keep every pass in buffers: the ProgramRenderer compositor owns the
    // screen. postprocessing auto-enables renderToScreen on the LAST pass,
    // which would draw the deck straight to screen and leave outputBuffer
    // empty for the compositor (black frame).
    this.composer.autoRenderToScreen = false
    for (const pass of this.composer.passes) pass.renderToScreen = false
  }

  /** Result texture (tonemapped linear HalfFloat) for the compositor. */
  get texture(): THREE.Texture {
    return this.composer.outputBuffer.texture
  }

  /** Per-frame parameter drive (the body of the former Effects useFrame). */
  private drive(deck: DeckRuntime, elapsed: number): void {
    const g = deck.read('effects.glitch')
    this.bloom.intensity = deck.read('effects.bloom') * (1 + audioFrame.bands[HIGH_BAND])
    const c = deck.read('effects.chroma') * (0.002 + audioFrame.onsetEnv * 0.01)
    this.chroma.offset.set(c, c * 0.6)
    this.glitch.mode = audioFrame.onsetEnv * g > 0.25 ? GlitchMode.CONSTANT_WILD : GlitchMode.DISABLED
    this.scan.blendMode.opacity.value = deck.read('effects.scanline')
    this.fisheye.uniforms.get('intensity')!.value = deck.punch.value * deck.read('punch.warp')
    this.grain.uniforms.get('grain')!.value = deck.read('effects.grain')
    this.grain.uniforms.get('vignette')!.value = deck.read('effects.vignette')
    this.grain.uniforms.get('gvTime')!.value = elapsed % 64
    this.hud.uniforms.get('hudMap')!.value = deck.hudSurface().texture
    this.hud.uniforms.get('opacity')!.value =
      deck.read('hud.visible') > 0.5 ? deck.read('hud.opacity') : 0
  }

  render(deck: DeckRuntime, dt: number, elapsed: number): void {
    if (this.disposed) return
    this.drive(deck, elapsed)
    this.composer.render(dt)
  }

  /** Size every buffer to the renderer's current drawing buffer. setSize must
   *  receive the renderer's LOGICAL (CSS) size: postprocessing forwards any
   *  other value to renderer.setSize as a CSS size, and the old pixel-size
   *  call multiplied the canvas by the DPR on every resize (1600x900 @2x grew
   *  to 12800x7200 → black on 4K). Equal sizes skip that call entirely. */
  resize(samples: number): void {
    if (this.disposed) return
    if (this.composer.multisampling !== samples) this.composer.multisampling = samples
    const logical = this.composer.getRenderer().getSize(this.logicalSize)
    this.composer.setSize(logical.x, logical.y, false)
  }

  private readonly logicalSize = new THREE.Vector2()

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.bloom.dispose()
    this.fisheye.dispose()
    this.chroma.dispose()
    this.hud.dispose()
    this.glitch.dispose()
    this.scan.dispose()
    this.grain.dispose()
    this.composer.dispose()
  }
}
