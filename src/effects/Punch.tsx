// Advances this deck's punch-in envelope each frame toward the deck's
// `punch.trigger` param (keyboard/MIDI-driven). Placed in the deck before
// CameraRig/Effects so those consumers read an up-to-date envelope.
import { useFrame } from '@react-three/fiber'
import { advancePunch } from './envelope'
import { useDeck } from '../render/DeckContext'

export function Punch() {
  const deck = useDeck()
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05) // clamp like CameraRig (avoid tab-refocus jumps)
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
