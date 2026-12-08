// Satellite grammar: a satellite: bus, folding solar wings, dishes, booms, thrusters.
// Placeholder shell until the grammar lands; it already honours the shared
// contract (budget, anchored root, posed parts, framing) checked by
// patternGenerators.test.ts.
import * as THREE from 'three'
import { range } from '../../lib/random'
import { BAND_COUNT } from '../../audio/bands'
import type { MachineConfig, MachinePart } from '../generate'
import { Grammar, randomUnit } from '../grammarKit'

export function generateSatellite(config: MachineConfig): MachinePart {
  const g = new Grammar(config)
  const rng = g.rng
  while (!g.full()) {
    const dir = randomUnit(rng)
    const position = dir.clone().multiplyScalar(range(rng, 1.2, 2.2))
    const quaternion = new THREE.Quaternion()
    g.add('satBus', {
      position, quaternion, scale: [0.4, 0.4, 0.4], band: rng() * BAND_COUNT,
      alternates: [{ position: position.clone().multiplyScalar(1.2), quaternion }],
      escape: dir,
    })
  }
  return g.root
}
