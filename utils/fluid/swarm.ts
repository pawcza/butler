/* The droplets: one swarm across the whole page, with a habit for each state. Positions are CSS pixels, y up. */

/** What the page shows butler doing. */
export type FluidState = 'IDLE' | 'LISTENING' | 'THINKING' | 'SPEAKING'

export const MAX_DROPS = 90
const NARROW_DROPS = 48

export interface Stage {
  width: number
  height: number
  /** Centre of the shape and the size of one of its units. */
  cx: number
  cy: number
  unit: number
}

interface Droplet {
  /** These keep close to the shape at rest. */
  companion: boolean
  hx: number
  hy: number
  x: number
  y: number
  vx: number
  vy: number
  r: number
  z: number
  p: number
  a: number
  speed: number
  orbit: number
  swing: number
  /** How much of it is left: it shrinks into the shape as it is absorbed. */
  fac: number
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export class Swarm {
  readonly drops: Droplet[]
  private hear = 0
  private mull = 0
  private talk = 0
  private settled = false

  constructor(width: number, private readonly calm: boolean = false) {
    this.drops = Array.from({ length: width < 760 ? NARROW_DROPS : MAX_DROPS }, (_, i) => ({
      companion: i < 16,
      hx: Math.random(), hy: Math.random(), x: 0, y: 0, vx: 0, vy: 0,
      r: 2 + Math.pow(Math.random(), 2.4) * 9,
      z: Math.random(),
      p: Math.random() * Math.PI * 2,
      a: i / 16 * Math.PI * 2 + Math.random(),
      speed: (0.14 + Math.random() * 0.26) * (i % 2 ? 1 : -1),
      orbit: 0.74 + Math.random() * 0.3,
      swing: 0.3 + Math.random() * 0.4,
      fac: 1,
    }))
  }

  /** A shove for the droplets near the shape. */
  splash(force: number): void {
    if (this.calm) return
    for (const d of this.drops) {
      if (!d.companion) continue
      const a = Math.random() * Math.PI * 2, v = Math.random() * force * 130
      d.vx += Math.cos(a) * v
      d.vy += Math.sin(a) * v
    }
  }

  drive(dt: number, time: number, state: FluidState, stage: Stage): void {
    // the page opens mid-drift: the first seconds of motion are played out before anything is drawn
    if (!this.settled) {
      this.settled = true
      for (const d of this.drops) {
        d.x = d.hx * stage.width
        d.y = d.hy * stage.height
      }
      for (let i = 420; i > 0; i--) this.step(1 / 30, time - i / 30, 'IDLE', stage)
    }
    this.step(dt, time, state, stage)
  }

  private step(seconds: number, t: number, state: FluidState, { width: W, height: H, cx, cy, unit }: Stage): void {
    const dt = this.calm ? seconds * 0.15 : seconds
    const towards = (value: number, on: boolean, rate: number): number => value + ((on ? 1 : 0) - value) * (1 - Math.exp(-rate * seconds))
    this.hear = towards(this.hear, state === 'LISTENING', 3.5)
    this.mull = towards(this.mull, state === 'THINKING', 3)
    this.talk = towards(this.talk, state === 'SPEAKING', 3)
    const { hear, mull, talk } = this
    const rest = Math.max(0, 1 - hear - mull - talk)
    const ease = 1 - Math.exp(-2.2 * dt)

    for (const d of this.drops) {
      const dx = d.x - cx, dy = d.y - cy, dist = Math.hypot(dx, dy) + 0.01, ux = dx / dist, uy = dy / dist
      // ready: drift on a slow current; companions swing in through the shape and out
      let ax = (Math.sin(d.y * 0.008 + t * 0.31) + Math.sin((d.x + d.y) * 0.004 - t * 0.19)) * 11
      let ay = (Math.cos(d.x * 0.007 - t * 0.27) + Math.sin((d.x - d.y) * 0.005 + t * 0.23)) * 11
      d.a += dt * d.speed
      if (d.companion) {
        const o = (d.orbit + Math.sin(t * d.swing + d.p) * 0.42) * unit
        ax = (cx + Math.cos(d.a) * o - d.x) * 1.6
        ay = (cy + Math.sin(d.a) * o * 0.72 - d.y) * 1.6
        const m = Math.hypot(ax, ay)
        if (m > 160) { ax *= 160 / m; ay *= 160 / m }
      } else {
        ax += (d.hx * W - d.x) * 0.12
        ay += (d.hy * H - d.y) * 0.12
      }
      // listening: everything streams in, faster as it nears
      const inward = 70 + d.z * 70 + 9000 / (dist + 70)
      const lx = -ux * inward - uy * 30, ly = -uy * inward + ux * 30
      // thinking: the whole page wheels round the shape
      const ring = unit * (0.95 + d.z * d.z * 4.2), spin = 42 + 100 * unit / (dist + unit), pull = (ring - dist) * 0.7
      const tx = -uy * spin + ux * pull, ty = ux * spin + uy * pull
      // speaking: a steady stream leaves the shape for the edges
      const out = 55 + d.z * 80, sx = ux * out - uy * 12, sy = uy * out + ux * 12

      d.vx += (ax * rest + lx * hear + tx * mull + sx * talk - d.vx) * ease
      d.vy += (ay * rest + ly * hear + ty * mull + sy * talk - d.vy) * ease
      d.x += d.vx * dt
      d.y += d.vy * dt

      // nothing is moved somewhere else while it can still be seen
      if (state === 'LISTENING') {
        if (dist < unit * 0.22 && d.fac < 0.06) enterFromEdge(d, W, H)
      } else if (state === 'SPEAKING' && talk > 0.95) {
        if (d.x < -20 || d.x > W + 20 || d.y < -20 || d.y > H + 20) {
          const a = Math.random() * Math.PI * 2
          d.x = cx + Math.cos(a) * unit * 0.12
          d.y = cy + Math.sin(a) * unit * 0.12
          d.vx = Math.cos(a) * 40
          d.vy = Math.sin(a) * 40
        }
      } else if (state === 'IDLE' && (d.x < -200 || d.x > W + 200 || d.y < -200 || d.y > H + 200)) {
        enterFromEdge(d, W, H)
      }
      const absorbed = Math.min(1, hear + talk)
      d.fac = 1 - absorbed * (1 - smooth(0.15, 0.75, Math.hypot(d.x - cx, d.y - cy) / unit))
    }
  }

  /** Writes each droplet as x, y, z, radius in the shape's units. */
  write(into: Float32Array, { cx, cy, unit }: Stage): void {
    into.fill(0)
    this.drops.forEach((d, i) => {
      into.set([(d.x - cx) / unit, (d.y - cy) / unit, 0, d.r * d.fac / unit - 0.07 * (1 - d.fac)], i * 4)
    })
  }
}

/** Just off a random edge of the page. */
function enterFromEdge(d: Droplet, W: number, H: number): void {
  const out = 20 + Math.random() * 160, t = Math.random() * (W + H) * 2
  if (t < W) { d.x = t; d.y = -out } else if (t < 2 * W) { d.x = t - W; d.y = H + out } else if (t < 2 * W + H) { d.x = -out; d.y = t - 2 * W } else { d.x = W + out; d.y = t - 2 * W - H }
  d.vx = 0
  d.vy = 0
}
