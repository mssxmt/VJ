// Render-style vocabulary shared by partStyles.ts and the grammar modules
// (a leaf module: grammars register their style without importing
// partStyles, which imports them).
import type { PartType } from './generate'

export interface MaterialSpec {
  tone: 'main' | 'accent'
  /** Lerp of the palette tone toward white (polished mercury reads bright). */
  lighten: number
  roughness: number
  flatShading: boolean
  envMapIntensity: number
  /** Engraved panel-line albedo from the shared atlas (panelTexture.ts). */
  panels: boolean
}

export interface PatternStyle {
  /** How symmetry copies are laid out: 'radial' turns copies about the
   *  object's own axis (they interpenetrate into one denser body); 'ring'
   *  stands them around a circle (tall/columnar grammars would otherwise
   *  just overlap along the axis). */
  copyMode: 'radial' | 'ring'
  wireTypes: ReadonlySet<PartType>
  /** Wire overlays go on the N largest wire-type parts. */
  wireCount: number
  /** HUD brackets favour these silhouettes. */
  trackPreferred: ReadonlySet<PartType>
  /** Scatter distance multiplier. Ordered grammars breathe instead of
   *  exploding: at full reactivity a stack thrown 2 units sideways is a pile
   *  of tiles, not a totem. */
  scatter: number
  material(type: PartType): MaterialSpec
}

export const spec = (
  tone: MaterialSpec['tone'],
  roughness: number,
  flatShading: boolean,
  panels: boolean,
  envMapIntensity = 1,
  lighten = 0,
): MaterialSpec => ({ tone, roughness, flatShading, panels, envMapIntensity, lighten })

export const set = (...types: PartType[]) => new Set<PartType>(types)
