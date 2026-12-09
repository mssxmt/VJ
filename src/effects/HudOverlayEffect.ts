import { Effect } from 'postprocessing'
import { Uniform } from 'three'
import { wrapEffect } from '@react-three/postprocessing'
import { EMPTY_HUD_TEXTURE } from '../render/DeckContext'

// Composites the deck's HUD canvas over the tonemapped image. Lives in the
// effect chain (not the DOM) so canvas.captureStream recordings contain the
// HUD. The texture binds to a placeholder here and is switched to the deck's
// real surface imperatively every frame (Effects useFrame): wrapEffect keys
// its args memo on JSON.stringify(props), which would serialize a
// THREE.Texture.
const fragmentShader = /* glsl */ `
uniform sampler2D hudMap;
uniform float opacity;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (opacity <= 0.0) {
    outputColor = inputColor;
    return;
  }
  vec4 hud = texture2D(hudMap, uv);
  float a = hud.a * opacity;
  outputColor = vec4(mix(inputColor.rgb, hud.rgb, a), inputColor.a);
}
`

export class HudOverlayEffectImpl extends Effect {
  constructor() {
    super('HudOverlayEffect', fragmentShader, {
      uniforms: new Map<string, Uniform>([
        ['hudMap', new Uniform(EMPTY_HUD_TEXTURE)],
        ['opacity', new Uniform(0)],
      ]),
    })
  }
}

// opacity uniform driven per-frame via ref.uniforms (FisheyeEffect pattern).
export const HudOverlayEffect = wrapEffect(HudOverlayEffectImpl as never)
