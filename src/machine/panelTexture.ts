// Procedural panel-line albedo for hard-surface parts, packed into ONE shared
// atlas: 16 seeded asymmetric layouts (engraved grooves + rivets + diagonal
// lines) on a 4x4 grid. The instanced renderer picks a cell and a flip per
// part (PANEL_VARIANTS looks), so parts still differ from each other — the
// former one-CanvasTexture-per-part scheme cost a texture upload and a
// material per part on every regenerate.
import * as THREE from 'three'
import { createRng, range } from '../lib/random'

const CELL = 256
const GRID = 4
/** Distinct looks: 16 cells x 4 UV flips. */
export const PANEL_VARIANTS = GRID * GRID * 4
/** UV inset per cell edge (fraction of the atlas) so mip filtering does not
 *  bleed a neighbouring layout into a part's faces. */
export const PANEL_INSET = 3 / (CELL * GRID)

// Dark-chrome tuning: albedo multiplies the near-black material tint, so the
// base sits mid-grey and the grooves/highlights carry the panel detail as
// glints rather than print.
const BASE = '#9aa0a8'
const GROOVE = '#23262b'
const HI = '#eef2f6'

/** Draw one asymmetric panel-line layout into the S x S square at (ox, oy). */
function drawPanel(g: CanvasRenderingContext2D, ox: number, oy: number, S: number, seed: number): void {
  const rng = createRng((seed * 2654435761) >>> 0)
  g.save()
  g.translate(ox, oy)
  g.beginPath()
  g.rect(0, 0, S, S)
  g.clip()
  g.fillStyle = BASE
  g.fillRect(0, 0, S, S)

  const rect = (x: number, y: number, w: number, h: number, lineW: number) => {
    g.strokeStyle = GROOVE
    g.lineWidth = lineW
    g.strokeRect(x, y, w, h)
    g.strokeStyle = HI
    g.lineWidth = 1
    g.strokeRect(x + lineW + 1, y + lineW + 1, w - 2 * lineW - 2, h - 2 * lineW - 2)
  }
  const rivets = (x: number, y: number, w: number, h: number, n: number) => {
    g.fillStyle = GROOVE
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n
      for (const py of [y, y + h]) {
        g.beginPath()
        g.arc(x + t * w, py, 2.4, 0, Math.PI * 2)
        g.fill()
      }
    }
  }

  rect(8, 8, S - 16, S - 16, 3)
  const panelCount = 3 + Math.floor(rng() * 3)
  for (let i = 0; i < panelCount; i++) {
    const w = range(rng, 40, 120)
    const h = range(rng, 40, 120)
    const x = Math.floor(range(rng, 14, S - 14 - w))
    const y = Math.floor(range(rng, 14, S - 14 - h))
    rect(x, y, w, h, 2)
    if (rng() < 0.6) rivets(x, y, w, h, 2 + Math.floor(rng() * 3))
  }

  g.strokeStyle = GROOVE
  g.lineWidth = 2
  const divs = 1 + Math.floor(rng() * 2)
  for (let i = 0; i < divs; i++) {
    g.beginPath()
    if (rng() < 0.5) {
      const x = Math.floor(range(rng, 40, S - 40))
      g.moveTo(x, 14)
      g.lineTo(x, S - 14)
    } else {
      const y = Math.floor(range(rng, 40, S - 40))
      g.moveTo(14, y)
      g.lineTo(S - 14, y)
    }
    g.stroke()
  }
  const diags = 1 + Math.floor(rng() * 3)
  for (let i = 0; i < diags; i++) {
    g.beginPath()
    g.moveTo(range(rng, 14, S - 14), range(rng, 14, S - 14))
    g.lineTo(range(rng, 14, S - 14), range(rng, 14, S - 14))
    g.stroke()
  }
  if (rng() < 0.5) {
    g.beginPath()
    g.arc(range(rng, 50, S - 50), range(rng, 50, S - 50), range(rng, 10, 22), 0, Math.PI * 2)
    g.stroke()
  }
  g.restore()
}

let atlas: THREE.CanvasTexture | null = null

/** The shared atlas (module-lifetime: both decks and every material bind the
 *  same texture, so it is never disposed). */
export function getPanelAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas
  const cv = document.createElement('canvas')
  cv.width = CELL * GRID
  cv.height = CELL * GRID
  const g = cv.getContext('2d')!
  for (let i = 0; i < GRID * GRID; i++) {
    drawPanel(g, (i % GRID) * CELL, Math.floor(i / GRID) * CELL, CELL, i + 1)
  }
  atlas = new THREE.CanvasTexture(cv)
  atlas.colorSpace = THREE.SRGBColorSpace
  atlas.anisotropy = 4
  return atlas
}

/** Stable look index (0..PANEL_VARIANTS-1) for a part id. */
export function panelVariant(partId: number): number {
  return ((partId * 2654435761) >>> 0) % PANEL_VARIANTS
}
