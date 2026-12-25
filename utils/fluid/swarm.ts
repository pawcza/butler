/*
 * Loose droplets with lives of their own. They drift slowly in from outside the page and keep off the
 * shape: it is the mouse that drives them into it (or listening, which draws them in). The shape counts
 * what it swallows and swells. Full, it bursts them all back out and off the page. None may blink out:
 * short of that burst, the page's edges bounce them back. Drawn with the liquid, so they merge with it. Shape units, origin at the shape.
 */
import type { FluidState } from './state'

export const DROPS = 72
/** As many as the shape can hold: the last one bursts it. */
export const FULL = 60
/** As many as drift about, short of which more come in. */
const ROAMING = 22
/** Seconds it takes to sink into the liquid once touching. */
const SINK = 0.55
/** How near the liquid counts as touching it. */
const TOUCH = 0.1
/** Seconds after being driven that one can still be swallowed. */
const CHASED = 1.6
/** Seconds a burst carries them before their habits take hold again. */
const FLING = 0.9
/** How far off the cursor is noticed, and how hard they flee it. */
const FEAR = 0.75
const FLIGHT = 13
/** At rest, how far out from the middle they are kept, in the shape's own size. */
const ALOOF = 1.4
/** How much speed a bounce off the page's edge keeps, and the least it comes away with. */
const BOUNCE = 0.85
const REBOUND = 0.35
/** How far back of the shape's surface the loose ones travel. */
const BEHIND = 0.3

/** How far the page reaches from the shape, in its units. */
export interface Reach { left: number; right: number; bottom: number; top: number }

/** A point on the shape as it is now; the same `n` keeps pointing at the same place in the liquid. */
export type Surface = (n: number) => [number, number, number]

interface Droplet {
  /** 0 not to be seen, 1 loose, 3 sinking into the shape. */
  stage: 0 | 1 | 3
  /** Still on its way in from outside: the edges let it through. */
  entering: boolean
  /** Thrown by a burst: on its way off the page for good. */
  leaving: boolean
  /** Seconds left of a burst's throw. */
  fling: number
  /** Seconds left in which the mouse still counts as driving it. */
  chased: number
  /** Seconds in this stage, and how long it waits before coming in. */
  age: number
  span: number
  x: number; y: number; z: number; vx: number; vy: number
  /** The place on the shape it is going to. */
  anchor: number
  r: number; depth: number; phase: number
  /** Where it likes to be, as a share of the page. */
  hx: number; hy: number
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export class Swarm {
  /** x, y, z and radius, per droplet. A radius of 0 is one that is not to be seen. */
  readonly balls = new Float32Array(DROPS * 4)
  /** The direction each is stretched in, its length being how much. */
  readonly axes = new Float32Array(DROPS * 3)
  private readonly drops: Droplet[]
  /** Where droplets pushed or landed on the liquid in the last step, and how fast: x, y, vx, vy. */
  readonly hits: Array<[number, number, number, number]> = []
  /** Where the cursor or finger is, the thing they are afraid of. */
  threat: [number, number] | null = null
  /** How many the shape holds. */
  count = 0
  /** True for the one step in which it burst. */
  burst = false
  private since = 0

  constructor(private readonly random: () => number = Math.random, private readonly calm = false) {
    this.drops = Array.from({ length: DROPS }, () => ({
      stage: 0 as const, entering: false, leaving: false, fling: 0, chased: 0, age: 0, span: random() * 3,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, anchor: 0,
      r: 0.062 + random() ** 2 * 0.06,
      depth: random() * 2 - 1,
      phase: random() * Math.PI * 2,
      hx: random(), hy: random(),
    }))
  }

  /** `clear` holds them off a shape that has to be read; `size` is how swollen the shape is, 1 at rest. */
  step(dt: number, time: number, state: FluidState, reach: Reach, surface: Surface, clear = false, size = 1): void {
    const step = this.calm ? dt * 0.15 : dt
    this.hits.length = 0
    this.burst = false
    this.since += step
    let out = this.drops.filter((d) => d.stage === 1 && !d.leaving).length
    this.drops.forEach((d, i) => {
      d.age += step
      if (d.stage === 0) {
        // too few about: another drifts in, one at a time
        const wait = state === 'LISTENING' ? 0.15 : 0.45
        if (out < ROAMING && this.since > wait && d.age > d.span) {
          this.arrive(d, reach)
          out++
          this.since = 0
        }
      } else if (d.stage === 3) this.sink(d, step, surface)
      else this.move(d, step, time, state, reach, surface, clear, size)
      this.write(d, i, time)
    })
    if (this.count >= FULL && !clear) this.explode(time, surface)
  }

  /** In from just off one of the page's edges, heading inwards. */
  private arrive(d: Droplet, reach: Reach): void {
    const width = reach.left + reach.right, height = reach.bottom + reach.top
    const along = this.random() * (width + height) * 2, out = d.r + 0.08
    if (along < width) { d.x = along - reach.left; d.y = -reach.bottom - out }
    else if (along < 2 * width) { d.x = along - width - reach.left; d.y = reach.top + out }
    else if (along < 2 * width + height) { d.x = -reach.left - out; d.y = along - 2 * width - reach.bottom }
    else { d.x = reach.right + out; d.y = along - 2 * width - height - reach.bottom }
    const tx = (this.random() - 0.5) * width * 0.6, ty = (this.random() - 0.5) * height * 0.5
    const away = Math.hypot(tx - d.x, ty - d.y) || 1, speed = 0.3 + this.random() * 0.25
    d.vx = (tx - d.x) / away * speed
    d.vy = (ty - d.y) / away * speed
    d.z = d.depth * 0.15 - BEHIND
    d.stage = 1
    d.entering = true
    d.leaving = false
    d.fling = 0
    d.chased = 0
    d.age = 0
  }

  /** Full: what it swallowed goes flying, and whatever is near is blown along. */
  private explode(time: number, surface: Surface): void {
    this.burst = true
    let thrown = this.count
    this.count = 0
    this.drops.forEach((d, i) => {
      const fresh = d.stage === 0 && thrown > 0
      if (fresh) {
        thrown--
        ;[d.x, d.y, d.z] = surface(Math.floor(this.random() * 1e6))
        d.entering = false
        d.leaving = true
      } else if (d.stage === 0) return
      d.stage = 1
      d.age = 0
      d.chased = 0
      const a = Math.atan2(d.y, d.x) + (this.random() - 0.5) * 1.2
      const speed = fresh ? 2.2 + this.random() * 1.8 : 1.2
      d.vx = Math.cos(a) * speed
      d.vy = Math.sin(a) * speed
      d.fling = FLING
      if (fresh) this.hits.push([d.x, d.y, d.vx, d.vy])
      this.write(d, i, time)
    })
  }

  private move(d: Droplet, dt: number, time: number, state: FluidState, reach: Reach, surface: Surface, clear: boolean, size: number): void {
    const dist = Math.hypot(d.x, d.y) + 1e-3, ux = d.x / dist, uy = d.y / dist
    d.fling = Math.max(0, d.fling - dt)
    d.chased = Math.max(0, d.chased - dt)
    const drawn = state === 'LISTENING' && !clear
    if (d.leaving) return this.leave(d, dt, reach)

    let ax: number, ay: number
    if (drawn) {
      // drawn to the liquid, faster as it nears
      if (!d.anchor || d.age % 1 < dt) this.aim(d, surface)
      const [x, y] = surface(d.anchor)
      const dx = x - d.x, dy = y - d.y, gap = Math.hypot(dx, dy) + 1e-3
      const pull = 0.7 + Math.abs(d.depth) * 0.6 + 0.5 / (gap + 0.45)
      ax = (dx / gap - dy / gap * 0.22) * pull
      ay = (dy / gap + dx / gap * 0.22) * pull
    } else if (state === 'THINKING') {
      const ring = (1.35 + d.depth * d.depth * 0.6) * size, turn = 0.9 + 0.5 / (dist + 0.7), hold = ring - dist
      ax = -uy * turn + ux * hold
      ay = ux * turn + uy * hold
    } else if (state === 'SPEAKING') {
      const push = (0.3 + Math.abs(d.depth) * 0.3) * Math.max(0, 1 - (dist - 1) * 0.5)
      ax = ux * push - uy * 0.12
      ay = uy * push + ux * 0.12
    } else {
      // at rest: a slow amble about its own corner of the page
      const width = reach.left + reach.right, height = reach.bottom + reach.top
      ax = Math.sin(d.y * 1.3 + time * 0.23 + d.phase) * 0.07 + (d.hx * width - reach.left - d.x) * 0.07
      ay = Math.cos(d.x * 1.1 - time * 0.19 + d.phase) * 0.07 + (d.hy * height - reach.bottom - d.y) * 0.07
    }
    // thrown or just arrived, it keeps its own way a moment; slow to change its mind otherwise
    const ease = 1 - Math.exp(-(d.fling > 0 ? 0.5 : d.entering ? 0.4 : drawn ? 2.6 : 1.4) * dt)
    d.vx += (ax - d.vx) * ease
    d.vy += (ay - d.vy) * ease
    // the cursor is a mouse: run. Not while listening, when a held finger is how one talks.
    if (this.threat && state !== 'LISTENING') {
      const x = d.x - this.threat[0], y = d.y - this.threat[1], off = Math.hypot(x, y) || 1e-3
      if (off < FEAR) {
        const fright = (1 - off / FEAR) * FLIGHT * dt
        d.vx += x / off * fright
        d.vy += y / off * fright
        d.chased = CHASED
      }
    }
    // left to itself it keeps off the shape: only being driven, or drawn, gets it in
    const near = (clear ? 1.7 : ALOOF) * size
    if (!drawn && (clear || d.chased === 0) && dist < near) {
      d.vx += ux * (near - dist) * 3.5 * dt
      d.vy += uy * (near - dist) * 3.5 * dt
    }
    // once driven close, the shape reaches for it: surface tension does the last part
    if (!clear && !drawn && d.chased > 0 && dist < 2.2 * size) {
      d.vx -= ux * 2.4 * dt
      d.vy -= uy * 2.4 * dt
    }
    d.x += d.vx * dt
    d.y += d.vy * dt
    if (d.entering) d.entering = d.x < -reach.left || d.x > reach.right || d.y < -reach.bottom || d.y > reach.top
    else this.bounce(d, reach)
    // loose ones keep behind the shape: in front of it they would be inked onto it as rings
    d.z += (Math.min(d.z, d.depth * 0.15 - BEHIND) - d.z) * (1 - Math.exp(-7 * dt))
    if (!clear && d.fling === 0 && (drawn || d.chased > 0)) this.caught(d, surface)
  }

  /** Straight on, past the edge; only once out of sight is it done with. */
  private leave(d: Droplet, dt: number, reach: Reach): void {
    // the throw slows, but never so much that it hangs about
    const speed = Math.hypot(d.vx, d.vy) || 1e-3
    const keep = Math.max(1.4, speed * Math.exp(-0.5 * dt)) / speed
    d.vx *= keep
    d.vy *= keep
    d.x += d.vx * dt
    d.y += d.vy * dt
    if (d.x > -reach.left - d.r * 3 && d.x < reach.right + d.r * 3 && d.y > -reach.bottom - d.r * 3 && d.y < reach.top + d.r * 3) return
    d.stage = 0
    d.age = 0
    d.span = this.random() * 3
  }

  /** The page's edges are walls. True when it has just come off one. */
  private bounce(d: Droplet, reach: Reach): boolean {
    let hit = false
    const off = (at: number, speed: number, low: number, high: number): [number, number] => {
      if (at >= low && at <= high) return [at, speed]
      hit = true
      const away = Math.max(Math.abs(speed) * BOUNCE, REBOUND)
      return at < low ? [low, away] : [high, -away]
    }
    ;[d.x, d.vx] = off(d.x, d.vx, d.r - reach.left, reach.right - d.r)
    ;[d.y, d.vy] = off(d.y, d.vy, d.r - reach.bottom, reach.top - d.r)
    return hit
  }

  /** Takes it in, unless the last one is still going down: then it waits against the skin. */
  private land(d: Droplet): void {
    d.stage = 3
    d.age = 0
    this.hits.push([d.x, d.y, d.vx, d.vy])
  }

  /** Riding the liquid it touched, shrinking as it is taken in, and counted once it is. */
  private sink(d: Droplet, dt: number, surface: Surface): void {
    const [x, y, z] = surface(d.anchor), ease = 1 - Math.exp(-9 * dt)
    d.vx = (x - d.x) * 3
    d.vy = (y - d.y) * 3
    d.x += (x - d.x) * ease
    d.y += (y - d.y) * ease
    d.z += (z - d.z) * ease
    if (d.age < SINK) return
    d.stage = 0
    d.age = 0
    d.span = this.random() * 3
    this.count++
  }

  /** One driven into the liquid becomes part of it. */
  private caught(d: Droplet, surface: Surface): void {
    for (let k = 0; k < 24; k++) {
      const n = 1 + Math.floor(this.random() * 1e6), [x, y] = surface(n)
      if (Math.hypot(x - d.x, y - d.y) >= TOUCH + d.r) continue
      d.anchor = n
      return this.land(d)
    }
  }

  /** The nearest of a few places on the shape, so it need not cross the middle. */
  private aim(d: Droplet, surface: Surface): void {
    let best = Infinity
    for (let k = 0; k < 16; k++) {
      const n = 1 + Math.floor(this.random() * 1e6), [x, y] = surface(n)
      const gap = Math.hypot(x - d.x, y - d.y)
      if (gap < best) { best = gap; d.anchor = n }
    }
  }

  private write(d: Droplet, i: number, time: number): void {
    if (d.stage === 0) {
      this.balls.fill(0, i * 4, i * 4 + 4)
      return
    }
    const size = d.stage === 3 ? 1 - smooth(0, SINK, d.age) : 1
    const breath = 1 + 0.09 * Math.sin(time * 3.1 + d.phase * 2)
    const speed = Math.hypot(d.vx, d.vy)
    const scale = (1 + Math.min(speed * 0.45, 0.9) + 0.12 * Math.sin(time * 4.3 + d.phase)) / (speed || 1)
    this.axes.set(speed > 0.02 ? [d.vx * scale, d.vy * scale, 0] : [1, 0, 0], i * 3)
    this.balls.set([d.x, d.y, d.z, d.r * size * breath], i * 4)
  }
}
