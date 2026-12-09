// Per-instance emissive gain for the instanced layer families: an
// `instGlow` float attribute multiplies the material's emissive radiance, so
// each ring/bar lights with its own spectrum band while every instance still
// shares one material (one draw call). The machine renderer does the same
// with a vec3 (MachineObject.patchPartMaterial).
import * as THREE from 'three'

export function withInstanceGlow<M extends THREE.MeshStandardMaterial>(material: M): M {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instGlow;\nvarying float vInstGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInstGlow = instGlow;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vInstGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vInstGlow;')
  }
  material.customProgramCacheKey = () => 'vj-inst-glow'
  return material
}

/** Attach a dynamic `instGlow` attribute (all 1) to an instanced geometry. */
export function addGlowAttribute(geometry: THREE.BufferGeometry, count: number): THREE.InstancedBufferAttribute {
  const attr = new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1)
  attr.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('instGlow', attr)
  return attr
}
