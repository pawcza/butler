import { describe, it, expect } from 'vitest'
import { Pieces } from '../utils/fluid/pieces'
import { DROPS, FULL, Swarm } from '../utils/fluid/swarm'
import type { FluidState } from '../utils/fluid/state'
import { PIECES, distance, place, type ShapeName } from '../utils/fluid/shapes'
import { COUNT, Liquid, type Tube } from '../utils/fluid/liquid'

const SHAPES: ShapeName[] = ['ring', 'tetra', 'cube', 'gyro', 'knot', 'slab', 'bob', 'bowtie', 'cup', 'bell', 'hat', 'infinity', 'wave', 'atom']

describe('shapes', () => {
  it.each(SHAPES)('%s is made of the same number of pieces, all finite', (name) => {
    for (let i = 0; i < PIECES; i++) {
      const [a, b, mid, radius] = place(name, i, false, 3.2)
      expect([...a, ...b, ...mid, radius].every(Number.isFinite)).toBe(true)
    }
  })
})

describe('pieces', () => {
  it('settle exactly into the new shape after a change', () => {
    const pieces = new Pieces()
    let time = 0
    pieces.flow(1 / 60, time)
    pieces.reform('cube')
    expect(pieces.goo).toBe(1)
    for (let i = 0; i < 600; i++) pieces.flow(1 / 60, time += 1 / 60)
    for (const piece of pieces.list) {
      const [a, b] = place(piece.to.name, piece.to.i, piece.to.flip, time)
      expect(piece.to.name).toBe('cube')
      expect(distance(piece.p[0], a)).toBeLessThan(0.01)
      expect(distance(piece.p[1], b)).toBeLessThan(0.01)
    }
    // every place in the shape is taken by one piece
    expect(new Set(pieces.list.map((p) => p.to.i)).size).toBe(PIECES)
  })
})

describe('liquid', () => {
  // every particle belongs to one of these: a flat ring of 24 pieces
  const tubes: Tube[] = Array.from({ length: PIECES }, (_, i) => {
    const on = (t: number): [number, number, number] => [Math.cos(t * Math.PI * 2), Math.sin(t * Math.PI * 2), 0]
    return { p: on(i / PIECES), q: on((i + 1) / PIECES), mid: on((i + 0.5) / PIECES), r: 0.15 }
  })
  const run = (liquid: Liquid, seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) liquid.step(1 / 60, tubes) }
  const settled = () => {
    let n = 7
    const liquid = new Liquid(() => (n = (n * 16807) % 2147483647) / 2147483647)
    run(liquid, 4)
    return liquid
  }

  it('leans out towards a droplet close by', () => {
    const liquid = settled()
    const furthest = () => Math.max(...Array.from({ length: COUNT }, (_, i) => liquid.balls[i * 4]!))
    const before = furthest()
    const drop = new Float32Array([1.3, 0, 0, 0.1])
    for (let t = 0; t < 1; t += 1 / 60) liquid.step(1 / 60, tubes, 1, drop)
    expect(furthest()).toBeGreaterThan(before + 0.01)
  })

  it('settles on the shape', () => {
    const liquid = settled()
    for (let i = 0; i < COUNT; i++) expect(Math.abs(Math.hypot(liquid.balls[i * 4]!, liquid.balls[i * 4 + 1]!) - 1)).toBeLessThan(0.12)
  })
})

describe('swarm', () => {
  const reach = { left: 1.3, right: 1.3, bottom: 2.6, top: 2.6 }
  // the shape is a ring of radius 1
  const surface = (n: number): [number, number, number] => [Math.cos(n), Math.sin(n), 0]
  const make = () => {
    let n = 11
    return new Swarm(() => (n = (n * 16807) % 2147483647) / 2147483647)
  }
  const at = (swarm: Swarm, i: number) => ({ x: swarm.balls[i * 4]!, y: swarm.balls[i * 4 + 1]!, r: swarm.balls[i * 4 + 3]! })
  const outside = (x: number, y: number) => Math.abs(x) > reach.right || Math.abs(y) > reach.top
  const loose = (swarm: Swarm) => Array.from({ length: DROPS }, (_, i) => at(swarm, i)).filter((d) => d.r > 0).length

  /** Runs through `states`, watching every droplet each step. */
  function watch(states: readonly FluidState[], seconds: number, see: (was: ReturnType<typeof at>, now: ReturnType<typeof at>, swarm: Swarm) => void, swarm = make()) {
    const last = Array.from({ length: DROPS }, (_, i) => at(swarm, i))
    let bursts = 0
    states.forEach((state, turn) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        swarm.step(1 / 60, turn * seconds + t, state, reach, surface)
        if (swarm.burst) bursts++
        for (let i = 0; i < DROPS; i++) {
          const now = at(swarm, i)
          see(last[i]!, now, swarm)
          last[i] = now
        }
      }
    })
    return { swarm, bursts }
  }
  const TOUR = ['IDLE', 'LISTENING', 'THINKING', 'SPEAKING', 'LISTENING', 'IDLE'] as const

  /** A mouse circling outside the shape, on the far side of whatever it is after. */
  const herd = (swarm: Swarm, seconds: number, see: (s: Swarm) => void = () => {}) => {
    let bursts = 0
    for (let t = 0; t < seconds; t += 1 / 60) {
      swarm.threat = [Math.cos(t * 1.7) * 2, Math.sin(t * 1.7) * 2]
      swarm.step(1 / 60, t, 'IDLE', reach, surface)
      if (swarm.burst) bursts++
      see(swarm)
    }
    return bursts
  }

  it('only comes in from outside the page, until the shape bursts', () => {
    let arrived = 0
    watch(TOUR, 8, (was, now, swarm) => {
      if (was.r === 0 && now.r > 0 && !swarm.burst) {
        arrived++
        expect(outside(now.x, now.y)).toBe(true)
      }
    })
    expect(arrived).toBeGreaterThan(20)
  })

  it('never blinks out: it sinks into the liquid', () => {
    let sunk = 0
    watch(TOUR, 8, (was, now) => {
      // out of sight after a burst is leaving, not blinking out
      if (was.r > 0 && now.r === 0 && !outside(was.x, was.y)) {
        sunk++
        expect(Math.abs(Math.hypot(was.x, was.y) - 1)).toBeLessThan(0.3)
        expect(was.r).toBeLessThan(0.02)
      }
    })
    expect(sunk).toBeGreaterThan(10)
  })

  it('stays on the page once it is on it', () => {
    let burst = false
    watch(TOUR, 8, (was, now, swarm) => {
      burst ||= swarm.burst
      // until a burst, which throws them off the page on purpose
      if (!burst && was.r > 0 && now.r > 0 && !outside(was.x, was.y)) expect(outside(now.x, now.y)).toBe(false)
    })
  })

  it('leaves the shape unfed when left alone', () => {
    const swarm = make()
    watch(['IDLE'], 60, () => {}, swarm)
    expect(swarm.count).toBeLessThan(3)
    expect(loose(swarm)).toBeGreaterThanOrEqual(14)
  })

  it('fills when driven in, and bursts at the top', () => {
    const swarm = make()
    let most = 0
    const bursts = herd(swarm, 240, (s) => { most = Math.max(most, s.count) })
    expect(most).toBeGreaterThan(30)
    if (bursts) expect(most).toBe(FULL - 1)
    swarm.count = FULL
    swarm.step(1 / 60, 0, 'IDLE', reach, surface)
    expect(swarm.burst).toBe(true)
    expect(swarm.count).toBe(0)
    expect(loose(swarm)).toBeGreaterThan(50)
    // and off the page they go, leaving the usual few
    for (let t = 0; t < 8; t += 1 / 60) swarm.step(1 / 60, t, 'IDLE', reach, surface)
    expect(loose(swarm)).toBeLessThanOrEqual(25)
    expect(loose(swarm)).toBeGreaterThan(10)
  })

  it('flees the cursor', () => {
    const swarm = make()
    watch(['IDLE'], 20, () => {}, swarm)
    const i = Array.from({ length: DROPS }, (_, n) => n).find((n) => at(swarm, n).r > 0 && !outside(at(swarm, n).x, at(swarm, n).y))!
    const from = at(swarm, i)
    swarm.threat = [from.x + 0.1, from.y]
    watch(['IDLE'], 0.8, () => {}, swarm)
    expect(Math.hypot(at(swarm, i).x - from.x - 0.1, at(swarm, i).y - from.y)).toBeGreaterThan(0.4)
  })

  it('leaves a shape that has to be read alone', () => {
    const swarm = make()
    for (let t = 0; t < 20; t += 1 / 60) swarm.step(1 / 60, t, 'IDLE', reach, surface, true)
    expect(swarm.count).toBe(0)
    expect(loose(swarm)).toBeGreaterThan(5)
  })
})
