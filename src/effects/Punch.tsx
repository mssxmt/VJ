// Advances this deck's punch-in envelope each frame toward the deck's
// `punch.trigger` param (keyboard/MIDI-driven). Placed in the deck before
// DeckCameraRig/Effects so those consumers read an up-to-date envelope.
import { useDeckFrame } from '../render/useDeckFrame'
import { advancePunch } from './envelope'
import { useDeck } from '../render/DeckContext'

export function Punch() {
  const deck = useDeck()
  useDeckFrame((_, delta) => {
    const dt = Math.min(delta, 0.05) // clamp like DeckCameraRig (avoid tab-refocus jumps)
    deck.punch.value = advancePunch(
      deck.punch.value,
      deck.read('punch.trigger'),
      deck.read('punch.attack'),
      deck.read('punch.release'),
      dt,
    )
  })
  return null
}
