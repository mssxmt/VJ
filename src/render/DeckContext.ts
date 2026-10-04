// Deck runtime: the ownership seam that keeps every piece of per-scene
// mutable render state (tumble orientation, HUD tracking + surface, punch
// envelope, parameter resolution) inside one deck instance. Components read
// it via useDeck() instead of module singletons, so mounting two decks can
// never cross-talk. Audio input (bands/onset) stays global: there is one
// analysis source shared by every deck.
import { createContext, useContext } from 'react'
import * as THREE from 'three'
import { createHudTracking, type HudTracking } from '../hud/tracking'
import { createHudSurface, type HudSurface } from '../hud/hudCanvas'
import { createOrientation, type MachineOrientation } from '../machine/orientation'

export interface DeckRuntime {
  /** Resolve a param id to this deck's effective value (base + modulation). */
  read(id: string): number
  orientation: MachineOrientation
  tracking: HudTracking
  /** Lazy HUD paint surface; created on first paint/composite, never at
   *  module import (node tests must stay DOM-free). */
  hudSurface(): HudSurface
  /** Punch-in envelope (0-1) advanced by this deck's <Punch> component. */
  punch: { value: number }
}

export function createDeckRuntime(read: (id: string) => number): DeckRuntime {
  let surface: HudSurface | null = null
  return {
    read,
    orientation: createOrientation(),
    tracking: createHudTracking(),
    hudSurface() {
      if (!surface) surface = createHudSurface()
      return surface
    },
    punch: { value: 0 },
  }
}

/** 1x1 transparent placeholder so the overlay shader binds a valid sampler
 *  before the deck's HUD paints its first frame. Immutable and shared. */
export const EMPTY_HUD_TEXTURE = new THREE.DataTexture(
  new Uint8Array([0, 0, 0, 0]),
  1,
  1,
)

export const DeckContext = createContext<DeckRuntime | null>(null)

export function useDeck(): DeckRuntime {
  const deck = useContext(DeckContext)
  if (!deck) throw new Error('useDeck requires a DeckContext provider')
  return deck
}
