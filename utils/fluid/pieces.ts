/* The shape in motion: on a change the liquid breaks into chunks that cross over to new places. */
import { PIECES, distance, place, type ShapeName, type Vec3 } from './shapes'

/** Segments that travel together. */
const CHUNK = 4

interface Target { name: ShapeName; i: number; flip: boolean }

interface Piece {
  /** Where it is: two ends and the midpoint. */
  p: [Vec3, Vec3, Vec3]
  /** Offset from its target, and how fast that is changing. A spring takes both to zero. */
  o: [Vec3, Vec3, Vec3]
  v: [Vec3, Vec3, Vec3]
  r: number
  to: Target
  next: Target | null
  wait: number
  stiff: number
  turnDir: number
}

const zero = (): [Vec3, Vec3, Vec3] => [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
const AXES = [0, 1, 2] as const

export class Pieces {
  readonly list: Piece[] = Array.from({ length: PIECES }, (_, i) => ({
    p: zero(), o: zero(), v: zero(), r: 0.15, to: { name: 'ring', i, flip: false }, next: null, wait: 0, stiff: 46, turnDir: 1,
  }))
  shape: ShapeName = 'ring'
  /** How much the pieces run into each other: high while they travel, dying away at rest. */
  goo = 0
  private primed = false

  constructor(private readonly calm: boolean = false) {}

  /** Break up and send each chunk to a place across the new shape. */
  reform(name: ShapeName): void {
    if (name === this.shape) return
    this.shape = name
    // nothing has been drawn yet, so there is nothing to fly from
    if (!this.primed) {
      this.list.forEach((piece, i) => { piece.to = { name, i, flip: false } })
      return
    }
    const count = PIECES / CHUNK
    const shift = 2 + Math.floor(Math.random() * (count - 3))
    const turnDir = Math.random() < 0.5 ? 1 : -1
    for (let k = 0; k < count; k++) {
      const dest = (k + shift) % count
      const flip = Math.random() < 0.5
      for (let j = 0; j < CHUNK; j++) {
        const piece = this.list[k * CHUNK + j]!
        piece.next = { name, i: dest * CHUNK + (flip ? CHUNK - 1 - j : j), flip }
        piece.wait = k * 0.055 + j * 0.028
        piece.stiff = 30 + Math.random() * 26
        piece.turnDir = turnDir
      }
    }
    this.goo = 1
  }

  flow(dt: number, time: number): void {
    this.goo *= Math.exp(-1.2 * dt)
    for (const piece of this.list) {
      if (piece.next) {
        piece.wait -= dt
        if (piece.wait <= 0) this.depart(piece, piece.next, time)
      }
      const [a, b, mid, radius] = place(piece.to.name, piece.to.i, piece.to.flip, time)
      const goal = [a, b, mid] as const
      const k = this.calm ? 400 : piece.stiff
      const damp = Math.exp(-(this.calm ? 40 : 1.45 * Math.sqrt(k)) * dt)
      for (const e of AXES) {
        for (const j of AXES) {
          piece.v[e][j] = (piece.v[e][j] - piece.o[e][j] * k * dt) * damp
          piece.o[e][j] += piece.v[e][j] * dt
          piece.p[e][j] = goal[e][j] + piece.o[e][j]
        }
      }
      // a stretched piece thins, the way a thread of liquid does
      const stretch = (distance(a, b) + 0.12) / (distance(piece.p[0], piece.p[1]) + 0.12)
      piece.r += (radius * Math.max(0.5, Math.min(1.1, stretch)) - piece.r) * (1 - Math.exp(-10 * dt))
    }
    this.primed = true
  }

  /** Takes up the new target without moving: the difference becomes offset, which then melts away. */
  private depart(piece: Piece, next: Target, time: number): void {
    const was = place(piece.to.name, piece.to.i, piece.to.flip, time)
    piece.to = next
    piece.next = null
    const now = place(next.name, next.i, next.flip, time)
    for (const e of AXES) for (const j of AXES) piece.o[e][j] += was[e][j] - now[e][j]
    if (this.calm) return
    // a shove sideways and in depth, so it swings round rather than sliding straight over
    const mx = (piece.p[0][0] + piece.p[1][0]) / 2
    const my = (piece.p[0][1] + piece.p[1][1]) / 2
    const m = Math.hypot(mx, my) || 1
    const side = piece.turnDir * (1.3 + Math.random() * 1.4)
    const out = 0.3 + Math.random() * 1.1
    const deep = (Math.random() - 0.5) * 3.4
    for (const v of piece.v) {
      v[0] += -my / m * side + mx / m * out
      v[1] += mx / m * side + my / m * out
      v[2] += deep
    }
  }
}
