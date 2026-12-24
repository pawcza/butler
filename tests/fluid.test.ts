import { describe, it, expect } from 'vitest'
import { Pieces } from '../utils/fluid/pieces'
import { PIECES, distance, place, type ShapeName } from '../utils/fluid/shapes'
import { MAX_DROPS, Swarm, type FluidState, type Stage } from '../utils/fluid/swarm'

const SHAPES: ShapeName[] = ['ring', 'tetra', 'cube', 'gyro']
const stage: Stage = { width: 1200, height: 800, cx: 600, cy: 600, unit: 120 }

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

describe('swarm', () => {
  it('stays on or near the page through every state', () => {
    const swarm = new Swarm(false)
    let time = 0
    for (const state of ['IDLE', 'LISTENING', 'THINKING', 'SPEAKING', 'IDLE'] as FluidState[]) {
      for (let i = 0; i < 600; i++) swarm.drive(1 / 60, time += 1 / 60, state, stage)
      for (const d of swarm.drops) {
        expect(Number.isFinite(d.x + d.y)).toBe(true)
        expect(Math.abs(d.x - stage.cx)).toBeLessThan(2400)
      }
    }
  })

  it('writes a droplet for each and leaves the core slot free', () => {
    const swarm = new Swarm(true)
    const out = new Float32Array((MAX_DROPS + 1) * 4)
    swarm.drive(1 / 60, 0, 'IDLE', stage)
    swarm.write(out, stage)
    expect(swarm.drops.length).toBeLessThan(MAX_DROPS)
    expect(out[3]).toBeGreaterThan(0)
    expect(out[MAX_DROPS * 4 + 3]).toBe(0)
  })
})
