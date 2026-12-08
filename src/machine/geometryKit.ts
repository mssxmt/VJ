// Geometry helpers shared by the part vocabularies (partStyles.ts and each
// grammar's own parts module).
import * as THREE from 'three'

export const lathe = (pts: readonly [number, number][], segments: number) =>
  new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), segments)

export const tube = (pts: readonly [number, number, number][], segments: number, radius: number) =>
  new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))),
    segments,
    radius,
    12,
    false,
  )

/** Lathe with a crease at every profile corner. LatheGeometry averages the
 *  normals of the two segments meeting at a point, which rounds a smooth-
 *  shaded collar into a bulge; a zero-length segment between two copies of
 *  the corner gives each copy its own segment's normal. */
export const sharpLathe = (pts: readonly [number, number][], segments: number) =>
  lathe(pts.flatMap((p, i) => (i === 0 || i === pts.length - 1 ? [p] : [p, p])), segments)
