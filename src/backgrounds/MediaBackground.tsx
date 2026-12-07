// Media backgrounds (kind 6 = image, 7 = video): the user's own assets,
// fetched from the asset store by id and rendered as a fitted backdrop plane
// behind the object. Videos play MUTED as pure visual material — the
// analysis source stays the audio engine; the video's own audio never mixes
// in. Autoplay needs an explicit user gesture ("Enable media" in the Asset
// Browser); until then the first frame holds as a still.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { useDeckFrame } from '../render/useDeckFrame'
import * as THREE from 'three'
import { getAssetBlob } from '../assets/repository'
import { isVideoMime } from '../assets/types'
import type { KindProps } from './common'

type Fetched = { texture: THREE.Texture; video: HTMLVideoElement | null } | { error: string }

/** Load an asset into a texture; returns an error string when unavailable. */
async function loadAsset(assetId: string | null, video: boolean): Promise<Fetched> {
  if (!assetId) return { error: 'No media asset assigned' }
  const blob = await getAssetBlob(assetId)
  if (!blob) return { error: 'Media asset is missing from storage' }
  const url = URL.createObjectURL(blob)
  try {
    if (video) {
      const el = document.createElement('video')
      el.src = url
      el.muted = true // visual material only — audio never reaches analysis
      el.loop = true
      el.playsInline = true
      el.preload = 'auto'
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Video load timed out')), 15000)
        el.onloadeddata = () => { clearTimeout(timer); resolve() }
        el.onerror = () => { clearTimeout(timer); reject(new Error('Video failed to load')) }
      })
      const texture = new THREE.VideoTexture(el)
      texture.colorSpace = THREE.SRGBColorSpace
      return { texture, video: el }
    }
    const bitmap = await createImageBitmap(blob)
    const texture = new THREE.Texture(bitmap)
    texture.needsUpdate = true
    texture.colorSpace = THREE.SRGBColorSpace
    return { texture, video: null }
  } finally {
    // The texture holds its own reference; the loader URL can go — except
    // for video elements which need the URL alive.
    if (!video) URL.revokeObjectURL(url)
  }
}

export function MediaBackground({ density, depth, scale, assetId, kind }: Omit<KindProps, 'colors'> & { assetId: string | null; kind: 'image' | 'video' }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const [fetched, setFetched] = useState<Fetched | null>(null)
  const material = useRef<THREE.MeshBasicMaterial | null>(null)
  const isVideo = kind === 'video'

  useEffect(() => {
    let cancelled = false
    setFetched(null)
    loadAsset(assetId, isVideo).then((result) => {
      if (!cancelled) setFetched(result)
      else if ('texture' in result) {
        result.texture.dispose()
        result.video?.pause()
      }
    })
    return () => {
      cancelled = true
    }
  }, [assetId, isVideo])

  useEffect(() => {
    return () => {
      // Unmount/kind-switch: stop playback and free the texture. Video
      // object URLs are revoked after the element is done.
      if (fetched && 'texture' in fetched) {
        if (fetched.video) {
          fetched.video.pause()
          URL.revokeObjectURL(fetched.video.src)
        }
        fetched.texture.dispose()
      }
    }
  }, [fetched])

  useDeckFrame(() => {
    if (fetched && 'video' in fetched && fetched.video && isVideo) {
      // Playback rate from the speed param (0.25x..2x), muted always.
      const rate = 0.25 + density * 1.75
      if (Math.abs(fetched.video.playbackRate - rate) > 0.01) fetched.video.playbackRate = rate
    }
  })

  const aspect = useMemo(() => {
    if (!fetched || !('texture' in fetched)) return 16 / 9
    const image = fetched.texture.image as { width?: number; videoWidth?: number; height?: number; videoHeight?: number } | null
    const w = image?.videoWidth ?? image?.width ?? 16
    const h = image?.videoHeight ?? image?.height ?? 9
    return w / h
  }, [fetched])

  if (!fetched) return null
  if ('error' in fetched) return null // missing asset: keep the cleared backdrop

  // Place a plane far behind the object, sized to always cover the frustum
  // at that distance ("cover" fit); scale zooms, depth shifts vertically.
  const distance = 40
  const vFov = camera.fov * (Math.PI / 180)
  const planeH = 2 * distance * Math.tan(vFov / 2)
  const planeW = planeH * camera.aspect
  const coverScale = Math.max(planeW / aspect, planeH) / planeH
  const zoom = 0.5 + scale
  const height = planeH * coverScale * zoom
  const width = height * aspect
  // Neutral white base: imported media shows as authored. The scene palette
  // drives procedural backgrounds; multiplying media by the (near-black
  // default) palette color would black out every imported image.
  const tint = new THREE.Color(0xffffff)

  return (
    <mesh position={[0, (depth - 0.5) * planeH * 0.5, -distance]} renderOrder={-100}>
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial
        ref={material}
        map={fetched.texture}
        toneMapped={false}
        // density doubles as brightness for media (0 = dark, 0.5 = neutral).
        color={tint.multiplyScalar(0.4 + density * 1.2)}
        depthWrite={false}
      />
    </mesh>
  )
}

void isVideoMime
