// solid: the only background that owns no scene objects — it sets
// scene.background directly and restores whatever was there before on
// unmount. density/speed/depth/scale have no meaning for a flat fill.
import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { KindProps } from './common'

export function Solid({ colors }: KindProps) {
  const scene = useThree((s) => s.scene)

  useEffect(() => {
    const previous = scene.background
    scene.background = new THREE.Color(colors[0])
    return () => {
      scene.background = previous
    }
    // Color edits are handled by the updater effect below; this one must not
    // re-run on them or `previous` would capture our own color instance.
  }, [scene]) // eslint-disable-line react-hooks/exhaustive-deps

  const primary = colors[0]
  useEffect(() => {
    if (scene.background instanceof THREE.Color) scene.background.set(primary)
  }, [scene, primary])

  return null
}
