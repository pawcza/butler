import { describe, expect, it } from 'vitest'
import { SPACE, down, keyFor, release, strike, takeStruck } from '../utils/fluid/keys'

describe('the keyboard shape', () => {
  it('presses the key near where the letter is on a real keyboard', () => {
    expect([keyFor('q'), keyFor('p'), keyFor('a'), keyFor('m')]).toEqual([0, 3, 4, 7])
    expect(keyFor('Ż')).toBe(keyFor('z'))
    expect(keyFor('ł')).toBe(keyFor('l'))
    expect(keyFor('hello w')).toBe(keyFor('w'))
  })

  it('has keys for space, deleting and everything else', () => {
    expect([keyFor(' '), keyFor(null), keyFor('?')]).toEqual([SPACE, 3, 7])
  })

  it('goes down when struck and comes back up', () => {
    strike(2)
    expect(down[2]).toBe(1)
    expect(takeStruck()).toEqual([2])
    expect(takeStruck()).toEqual([])
    release(1)
    expect(down[2]).toBeLessThan(0.01)
  })
})
