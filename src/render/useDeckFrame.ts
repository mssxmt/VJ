// useFrame for deck content: runs only while this deck is part of the
// program mix (deck.active, set by the compositor before any priority-0
// callback). An idle deck B used to paint its 2K HUD canvas, integrate
// thousands of particles and animate every part each frame for nothing.
import { useFrame, type RootState } from '@react-three/fiber'
import { useDeck } from './DeckContext'

export function useDeckFrame(callback: (state: RootState, delta: number) => void, priority = 0): void {
  const deck = useDeck()
  useFrame((state, delta) => {
    if (deck.active.value) callback(state, delta)
  }, priority)
}
