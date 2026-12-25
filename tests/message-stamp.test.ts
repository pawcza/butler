import { describe, it, expect } from 'vitest'
import { messageStamp } from '../utils/chat-dates'

describe('messageStamp', () => {
  const now = new Date(2026, 11, 25, 15, 0)

  it('names today and yesterday, and dates the rest', () => {
    expect(messageStamp(new Date(2026, 11, 25, 14, 14), now)).toBe('Today 14:14')
    expect(messageStamp(new Date(2026, 11, 24, 19, 40), now)).toBe('Yesterday 19:40')
    expect(messageStamp(new Date(2026, 11, 3, 8, 12), now)).toBe('3 Dec 08:12')
    expect(messageStamp(new Date(2025, 11, 31, 8, 12), now)).toBe('31 Dec 2025 08:12')
  })
})
