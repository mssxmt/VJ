// Mapping from a layout position to an audioFrame.spectrum bin. Pure (no
// three) so the families share one definition and tests pin the mapping.

/** Fold an index around a ring so both neighbours of index 0 carry the bass
 *  and the opposite side carries the treble: 0 -> 0, n/2 -> 1. A ring laid out
 *  linearly would put a hard bass/treble seam at index 0. */
export function foldedPosition(index: number, count: number): number {
  if (count <= 1) return 0
  const u = (((index % count) + count) % count) / count
  return u < 0.5 ? u * 2 : (1 - u) * 2
}

/** Spectrum bin for a 0..1 position (0 = lowest bin). Clamped. */
export function binAt(position: number, bins: number): number {
  if (bins <= 0) return 0
  const p = Number.isFinite(position) ? Math.min(1, Math.max(0, position)) : 0
  return Math.min(bins - 1, Math.floor(p * bins))
}

/** Average of bins [from, to) — wide layouts sample a band, not one bin, so
 *  a ring of 8 elements still sees the whole spectrum. */
export function bandLevel(spectrum: ArrayLike<number>, from: number, to: number): number {
  const lo = Math.max(0, Math.min(spectrum.length - 1, Math.floor(from)))
  const hi = Math.max(lo + 1, Math.min(spectrum.length, Math.ceil(to)))
  let sum = 0
  for (let i = lo; i < hi; i++) sum += spectrum[i]
  return sum / (hi - lo)
}
