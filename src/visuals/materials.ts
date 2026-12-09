// One shared material builder so every visual family and the machine surface
// stay consistent: palette + preset decide the look, never per-component
// constants. Presets approximate the current dark-chrome language.
import * as THREE from 'three'
import type { MaterialPreset, Palette } from './types'

export interface PresetMaterialParams {
  color: string
  metalness: number
  roughness: number
  emissive: string
  emissiveIntensity: number
  flatShading: boolean
  wireframe: boolean
}

/** Parameter set for a MeshStandardMaterial under a preset+palette. */
export function presetMaterialParams(
  preset: MaterialPreset,
  palette: Palette,
): PresetMaterialParams {
  switch (preset) {
    case 'matte':
      return {
        color: palette.main,
        metalness: 0.05,
        roughness: 0.8,
        emissive: palette.emission,
        emissiveIntensity: 0.05,
        flatShading: true,
        wireframe: false,
      }
    case 'emissive':
      return {
        color: palette.emission,
        metalness: 0,
        roughness: 0.4,
        emissive: palette.emission,
        emissiveIntensity: 1.6,
        flatShading: false,
        wireframe: false,
      }
    case 'wire':
      return {
        color: palette.accent,
        metalness: 0.3,
        roughness: 0.5,
        emissive: palette.emission,
        emissiveIntensity: 0.35,
        flatShading: false,
        wireframe: true,
      }
    case 'chrome':
    default:
      return {
        color: palette.main,
        metalness: 1,
        roughness: 0.35,
        emissive: palette.emission,
        emissiveIntensity: 0.1,
        flatShading: true,
        wireframe: false,
      }
  }
}

/** Build a standard material for a family layer. Caller disposes. */
export function createPresetMaterial(preset: MaterialPreset, palette: Palette): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial(presetMaterialParams(preset, palette))
}
