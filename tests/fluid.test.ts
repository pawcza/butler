import { describe, it, expect } from 'vitest'
import { Pieces } from '../utils/fluid/pieces'
import { PIECES, distance, place, type ShapeName } from '../utils/fluid/shapes'
import { BLADE, COUNT, Liquid, type Tube } from '../utils/fluid/liquid'

const SHAPES: ShapeName[] = ['ring', 'tetra', 'cube', 'gyro', 'knot']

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
  const gone = (liquid: Liquid) => Array.from({ length: COUNT }, (_, i) => i).filter((i) => liquid.balls[i * 4 + 3] === 0)

  it('settles on the shape', () => {
    const liquid = settled()
    for (let i = 0; i < COUNT; i++) expect(Math.abs(Math.hypot(liquid.balls[i * 4]!, liquid.balls[i * 4 + 1]!) - 1)).toBeLessThan(0.12)
  })

  it('loses only what the blade passes over', () => {
    const liquid = settled()
    liquid.cut(0.6, 0, 1.4, 0)
    const lost = gone(liquid)
    expect(lost.length).toBeGreaterThan(0)
    for (const i of lost) {
      expect(liquid.balls[i * 4]!).toBeGreaterThan(0)
      expect(Math.abs(liquid.balls[i * 4 + 1]!)).toBeLessThanOrEqual(BLADE + 1e-6)
    }
  })

  it('grows back where it was', () => {
    const liquid = settled()
    liquid.cut(-1.4, 0, 1.4, 0)
    const lost = gone(liquid)
    run(liquid, 0.3)
    expect(liquid.whole(lost[0]!)).toBe(0)
    run(liquid, 3)
    expect(gone(liquid)).toHaveLength(0)
    for (const i of lost) expect(liquid.whole(i)).toBe(1)
  })
})
