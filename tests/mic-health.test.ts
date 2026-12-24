import { describe, it, expect } from 'vitest'
import { SILENT_AFTER_FRAMES, STALLED_AFTER_MS, createMicHealth } from '../utils/mic-health'

const live = [{ readyState: 'live' }]
const sound = new Int16Array([0, 3, -2])
const zeros = new Int16Array(3)

describe('mic health', () => {
  it('is fine while frames carry sound', () => {
    let time = 0
    const mic = createMicHealth(() => time)
    mic.opened()
    for (let i = 0; i < 100; i++) { time += 100; mic.frame(sound) }
    expect(mic.dead(live)).toBe(false)
  })

  it('is dead when the track ended, frames stopped, or only zeros arrive', () => {
    let time = 0
    const mic = createMicHealth(() => time)
    mic.opened()
    expect(mic.dead([{ readyState: 'ended' }])).toBe(true)
    time += STALLED_AFTER_MS + 1
    expect(mic.dead(live)).toBe(true)
    for (let i = 0; i < SILENT_AFTER_FRAMES; i++) mic.frame(zeros)
    expect(mic.dead(live)).toBe(true)
    mic.frame(sound)
    expect(mic.dead(live)).toBe(false)
  })
})
