import { describe, it, expect } from 'vitest'
import { chatGroup, chatStamp } from '../utils/chat-dates'
import { toolKind, toolLabel } from '../utils/tool-label'

describe('tool labels', () => {
  it('reads an MCP name as words and leaves a sentence alone', () => {
    expect(toolLabel('home__turn_on')).toBe('home · turn on')
    expect(toolLabel('Set living room lights to 30%')).toBe('Set living room lights to 30%')
  })
  it('picks an icon from the name', () => {
    expect(toolKind('google__list_events')).toBe('calendar')
    expect(toolKind('home__turn_on')).toBe('light')
    expect(toolKind('something_else')).toBe('other')
  })
})

describe('chat dates', () => {
  const now = new Date(2026, 11, 22, 9, 0)
  it('groups by calendar day, not by hours elapsed', () => {
    expect(chatGroup(new Date(2026, 11, 22, 0, 5), now)).toBe('Today')
    expect(chatGroup(new Date(2026, 11, 21, 23, 55), now)).toBe('Yesterday')
    expect(chatGroup(new Date(2026, 11, 18, 12, 0), now)).toBe('This week')
    expect(chatGroup(new Date(2026, 11, 2, 12, 0), now)).toBe('Earlier')
  })
  it('stamps recent chats with the time and old ones with the date', () => {
    expect(chatStamp(new Date(2026, 11, 22, 8, 5), now)).toBe('08:05')
    expect(chatStamp(new Date(2026, 11, 2, 12, 0), now)).toBe('2 Dec')
  })
})
