/*
 * The liquid itself: a few thousand particles, each with a home on one of the shape's 24 pieces and a
 * spring that pulls it there. Cut ones vanish and grow back. No drawing happens here.
 */
import { PIECES, type Vec3 } from './shapes'

export const COUNT = 4000
/** Seconds a cut particle stays gone, and then takes to grow back. */
const GONE = 0.7
const GROW = 0.9
/** Half the width of a cut, in shape units. */
export const BLADE = 0.13
/** Nothing is drawn thinner than this: thin tubes show every bump. */
const THINNEST = 0.105

/** A piece of the shape: both ends, a point its middle passes through, and its thickness. */
export interface Tube { p: Vec3; q: Vec3; mid: Vec3; r: number }

const smooth = (v: number): number => {
  const t = Math.max(0, Math.min(1, v))
  return t * t * (3 - 2 * t)
}

export class Liquid {
  /** x, y, z and radius, per particle. */
  readonly balls = new Float32Array(COUNT * 4)
  /** The direction each drop is stretched in, its length being how much. */
  readonly axes = new Float32Array(COUNT * 3)
  private readonly speeds = new Float32Array(COUNT * 3)
  /** Seconds until a cut particle is whole again. */
  private readonly missing = new Float32Array(COUNT)
  private readonly seeds: Array<{ piece: number; f: number; off: Vec3; stiff: number; size: number; wait: number }>

  constructor(random: () => number = Math.random) {
    this.seeds = Array.from({ length: COUNT }, (_, i) => {
      const a = random() * Math.PI * 2, z = random() * 2 - 1, r = Math.cbrt(random()) * 0.55, q = Math.sqrt(1 - z * z)
      return {
        piece: i % PIECES,
        // spread evenly along the piece, not at random: a random spread makes lumps
        f: (Math.floor(i / PIECES) * 0.618034) % 1,
        off: [q * Math.cos(a) * r, q * Math.sin(a) * r, z * r],
        stiff: 40 + random() * 50,
        size: 0.75 + random() * 0.4,
        wait: random() * 0.4,
      }
    })
    for (let i = 0; i < COUNT; i++) this.balls.set([(random() - 0.5) * 3, (random() - 0.5) * 3, 0, 0], i * 4)
  }

  /** How much of particle `i` there is: 0 just after a cut, 1 when whole. */
  whole(i: number): number {
    return smooth(1 - this.missing[i]! / GROW)
  }

  /** A blade dragged from a to b, in shape units: whatever it passes over disappears, at every depth. */
  cut(ax: number, ay: number, bx: number, by: number): void {
    const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy
    for (let i = 0; i < COUNT; i++) {
      const x = this.balls[i * 4]! - ax, y = this.balls[i * 4 + 1]! - ay
      const f = length > 0 ? Math.max(0, Math.min(1, (x * dx + y * dy) / length)) : 0
      if (Math.hypot(x - f * dx, y - f * dy) > BLADE) continue
      this.missing[i] = GROW + GONE + this.seeds[i]!.wait
      this.balls[i * 4 + 3] = 0
    }
  }

  /** A nudge to every particle, so a change of state ripples through. */
  splash(force: number): void {
    for (let i = 0; i < COUNT; i++) {
      const { off } = this.seeds[i]!
      for (let k = 0; k < 3; k++) this.speeds[i * 3 + k]! += off[k]! * force
    }
  }

  step(dt: number, tubes: Tube[], fat = 1): void {
    for (let i = 0; i < COUNT; i++) {
      const seed = this.seeds[i]!
      const tube = tubes[seed.piece]!
      const { p, q, mid } = tube
      const r = Math.max(tube.r, THINNEST)
      const f = seed.f
      const damp = Math.exp(-1.6 * Math.sqrt(seed.stiff) * dt)
      let tx = 0, ty = 0, tz = 0, fast = 0
      for (let k = 0; k < 3; k++) {
        const pull = mid[k]! - (p[k]! + q[k]!) / 2
        const goal = p[k]! + (q[k]! - p[k]!) * f + pull * 4 * f * (1 - f) + seed.off[k]! * r * 0.22
        const at = i * 4 + k
        const speed = (this.speeds[i * 3 + k]! + (goal - this.balls[at]!) * seed.stiff * dt) * damp
        this.speeds[i * 3 + k] = speed
        this.balls[at]! += speed * dt
        fast += speed * speed
        const along = q[k]! - p[k]! + pull * 4 * (1 - 2 * f)
        if (k === 0) tx = along
        else if (k === 1) ty = along
        else tz = along
      }
      fast = Math.sqrt(fast)
      const size = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
      // at rest a drop lies along its tube, less so near the end; flying, it stretches the way it goes
      let stretch = Math.min(2, 1.15 + Math.min(f, 1 - f) * size / r)
      if (fast > 0.8) {
        tx = this.speeds[i * 3]!
        ty = this.speeds[i * 3 + 1]!
        tz = this.speeds[i * 3 + 2]!
        stretch = 1 + Math.min(fast * 0.6, 1)
      }
      const scale = stretch / (Math.hypot(tx, ty, tz) || 1)
      this.axes[i * 3] = tx * scale
      this.axes[i * 3 + 1] = ty * scale
      this.axes[i * 3 + 2] = tz * scale
      this.missing[i] = Math.max(0, this.missing[i]! - dt)
      this.balls[i * 4 + 3] = r * (0.86 + (seed.size - 0.75) * 0.07) * 0.83 * fat * this.whole(i)
    }
  }
}
