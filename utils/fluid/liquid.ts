/*
 * The liquid itself: a few thousand particles, each with a home on one of the shape's 24 pieces and a
 * spring that pulls it there. No drawing happens here.
 */
import { PIECES, type Vec3 } from './shapes'

export const COUNT = 4000
/** Nothing is drawn thinner than this: thin tubes show every bump. */
const THINNEST = 0.105
/** How far a droplet's pull and push are felt, in shape units, and how strong each is. */
const REACH = 0.36
const PULL = 5.5
const KICK = 0.7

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
  private readonly seeds: Array<{ piece: number; f: number; off: Vec3; stiff: number; size: number }>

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
      }
    })
    for (let i = 0; i < COUNT; i++) this.balls.set([(random() - 0.5) * 3, (random() - 0.5) * 3, 0, 0], i * 4)
  }

  /** A nudge to every particle, so a change of state ripples through. */
  splash(force: number): void {
    for (let i = 0; i < COUNT; i++) {
      const { off } = this.seeds[i]!
      for (let k = 0; k < 3; k++) this.speeds[i * 3 + k]! += off[k]! * force
    }
  }

  /** A push on the liquid round one point: what a droplet does as it breaks off or lands. */
  poke(x: number, y: number, vx: number, vy: number): void {
    for (let i = 0; i < COUNT; i++) {
      const near = 1 - Math.hypot(this.balls[i * 4]! - x, this.balls[i * 4 + 1]! - y) / REACH
      if (near <= 0) continue
      this.speeds[i * 3]! += vx * near * near * KICK
      this.speeds[i * 3 + 1]! += vy * near * near * KICK
    }
  }

  /** `drops` are loose droplets as x, y, z, radius: the liquid leans out towards those close by. */
  step(dt: number, tubes: Tube[], fat = 1, drops?: Float32Array): void {
    const close: number[] = []
    if (drops) for (let at = 0; at < drops.length; at += 4) if (drops[at + 3]! > 0) close.push(drops[at]!, drops[at + 1]!, drops[at + 3]!)
    const goal = [0, 0, 0]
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
        goal[k] = p[k]! + (q[k]! - p[k]!) * f + pull * 4 * f * (1 - f) + seed.off[k]! * r * 0.22
      }
      // surface tension: what is near a droplet reaches for it, more for a bigger one
      for (let n = 0; n < close.length; n += 3) {
        const dx = close[n]! - goal[0]!, dy = close[n + 1]! - goal[1]!, away = dx * dx + dy * dy
        const far = REACH + close[n + 2]!
        if (away >= far * far) continue
        const near = 1 - Math.sqrt(away) / far
        const lean = Math.min(0.7, near * near * close[n + 2]! * PULL)
        goal[0]! += dx * lean
        goal[1]! += dy * lean
      }
      for (let k = 0; k < 3; k++) {
        const pull = mid[k]! - (p[k]! + q[k]!) / 2
        const at = i * 4 + k
        const speed = (this.speeds[i * 3 + k]! + (goal[k]! - this.balls[at]!) * seed.stiff * dt) * damp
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
      this.balls[i * 4 + 3] = r * (0.86 + (seed.size - 0.75) * 0.07) * 0.83 * fat
    }
  }
}
