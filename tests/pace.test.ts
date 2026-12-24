import { describe, it, expect } from 'vitest'
import { MIN_SCALE, createPace } from '../utils/fluid/pace'

const run = (pace: ReturnType<typeof createPace>, ms: number, frames: number): void => {
  for (let i = 0; i < frames; i++) pace.frame(ms)
}

describe('pace', () => {
  it('stays sharp at 60 and 90 frames a second', () => {
    for (const ms of [16.7, 11.1]) {
      const pace = createPace()
      run(pace, ms, 900)
      expect(pace.scale).toBe(1)
    }
  })

  it('shrinks the picture while frames are slow, down to a floor', () => {
    const pace = createPace()
    run(pace, 33, 30)
    expect(pace.scale).toBeLessThan(1)
    run(pace, 33, 600)
    expect(pace.scale).toBe(MIN_SCALE)
    expect(pace.fps).toBe(30)
  })

  it('does not keep retrying a size that was too slow', () => {
    const pace = createPace()
    run(pace, 22, 30)
    const settled = pace.scale
    run(pace, 16.7, 300)
    expect(pace.scale).toBeGreaterThan(settled)
    run(pace, 22, 30)
    const ceiling = pace.scale
    run(pace, 16.7, 3000)
    expect(pace.scale).toBeLessThan(1)
    expect(pace.scale).toBeGreaterThanOrEqual(ceiling)
  })

  it('ignores a stalled page', () => {
    const pace = createPace()
    run(pace, 4000, 100)
    expect(pace.scale).toBe(1)
  })
})
