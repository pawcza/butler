/*
 * Which droplets and pieces each patch of the screen can see, worked out once a frame so that no pixel
 * has to search all of them. It only has to be generous: the shader still tests each one on the list.
 */
import { PIECES } from './shapes'
import { MAX_DROPS } from './swarm'

/** Side of a tile in CSS pixels. */
export const TILE = 32
/** A slanted ray passes a sphere a little further out than straight on: the perspective never needs more. */
const SLANT = 1.1
/** How far past a piece the droplets can still pull the surface, as in the shader. */
const REACH = 0.21

export interface View {
  /** Centre of the shape and the size of one unit, in canvas pixels, y up. */
  cx: number
  cy: number
  unit: number
  /** Side of a tile in canvas pixels. */
  tile: number
  /** How far droplets stick to each other, and pieces run together, in units. */
  blend: number
  goo: number
}

/** Four words to a tile: three of droplet bits, one of piece bits. */
export function fillTiles(
  into: Uint32Array, cols: number, rows: number, view: View,
  drops: Float32Array, a: Float32Array, b: Float32Array, c: Float32Array,
): void {
  into.fill(0, 0, cols * rows * 4)
  const { cx, cy, unit, tile } = view

  /** Marks a box given in the shape's units. */
  const mark = (x0: number, y0: number, x1: number, y1: number, word: number, bit: number): void => {
    const left = Math.max(0, Math.floor((cx + x0 * unit) / tile)), right = Math.min(cols - 1, Math.floor((cx + x1 * unit) / tile))
    const low = Math.max(0, Math.floor((cy + y0 * unit) / tile)), high = Math.min(rows - 1, Math.floor((cy + y1 * unit) / tile))
    for (let row = low; row <= high; row++) {
      for (let col = left; col <= right; col++) into[(row * cols + col) * 4 + word]! |= 1 << bit
    }
  }

  for (let i = 0; i <= MAX_DROPS; i++) {
    const r = drops[i * 4 + 3]!
    if (r <= 0) continue
    const x = drops[i * 4]!, y = drops[i * 4 + 1]!, R = (r + view.blend + 0.06) * SLANT
    mark(x - R, y - R, x + R, y + R, i >>> 5, i & 31)
  }

  for (let i = 0; i < PIECES; i++) {
    const ax = a[i * 4]!, ay = a[i * 4 + 1]!, az = a[i * 4 + 2]!
    const bx = b[i * 3]!, by = b[i * 3 + 1]!, bz = b[i * 3 + 2]!
    const bend = Math.hypot(c[i * 3]!, c[i * 3 + 1]!, c[i * 3 + 2]!)
    const R = (Math.hypot(bx - ax, by - ay, bz - az) / 2 + bend + a[i * 4 + 3]! + view.goo + REACH) * SLANT
    const x = (ax + bx) / 2, y = (ay + by) / 2
    // perspective puts a point in depth anywhere between straight on and fully foreshortened
    const k = 1 - (az + bz) / 2 / 5
    mark(
      Math.min(x - R, (x - R) / k), Math.min(y - R, (y - R) / k),
      Math.max(x + R, (x + R) / k), Math.max(y + R, (y + R) / k), 3, i)
  }
}
