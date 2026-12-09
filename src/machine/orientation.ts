// Per-deck machine orientation. The deck's MachineObject writes its root
// (tumble) quaternion each frame; world-space effects in the same deck (e.g.
// the EMP beam) read it so they follow the machine's facing instead of being
// world-fixed. Instance state, not a module singleton: two decks tumbling
// independently must not overwrite each other.
import * as THREE from 'three'

export interface MachineOrientation {
  quaternion: THREE.Quaternion
}

export function createOrientation(): MachineOrientation {
  return { quaternion: new THREE.Quaternion() }
}
