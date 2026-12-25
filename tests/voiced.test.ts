import { describe, it, expect } from 'vitest'
import { voicedWindows } from '../utils/pcm'

const tone = (amplitude: number, samples: number) =>
  Int16Array.from({ length: samples }, (_, i) => Math.round(amplitude * Math.sin(i / 4)))

describe('voicedWindows', () => {
  it('hears nothing in silence, room noise or a single click', () => {
    expect(voicedWindows(new Int16Array(16000))).toBe(0)
    expect(voicedWindows(tone(200, 16000))).toBe(0)
    const click = new Int16Array(16000)
    click.set(tone(20000, 160), 640)
    expect(voicedWindows(click)).toBeLessThan(4)
  })

  it('counts the stretches with speech in them', () => {
    expect(voicedWindows(tone(3000, 3200))).toBe(10)
  })
})
