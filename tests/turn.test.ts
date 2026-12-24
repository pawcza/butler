import { describe, it, expect } from 'vitest'
import { turnsOf } from '../utils/turn'
import type { LogItem } from '../composables/useVoice'

const item = (id: string, kind: LogItem['kind'], text = '', tool?: string): LogItem =>
  ({ id, kind, text, streaming: false, at: 0, ...(tool ? { tool } : {}) })

describe('turnsOf', () => {
  const log = [
    item('q1', 'user', 'lights off'),
    item('c1', 'tool_call', '', 'home__light_off'),
    item('c2', 'tool_call', '', 'home__blinds'),
    item('o1', 'tool_output', 'ok'),
    item('o2', 'tool_output', 'Error: no answer'),
    item('a1', 'message', 'Done.'),
    item('q2', 'user', 'and tomorrow?'),
    item('c3', 'tool_call', '', 'calendar__list'),
  ]

  it('groups an exchange and matches results to calls in order', () => {
    const [first, second] = turnsOf(log, true)
    expect(first!.question!.text).toBe('lights off')
    expect(first!.tools.map((t) => t.status)).toEqual(['done', 'failed'])
    expect(first!.replies.map((r) => r.id)).toEqual(['a1'])
    expect(second!.tools.map((t) => t.status)).toEqual(['busy'])
  })

  it('leaves nothing running once the exchange is over', () => {
    expect(turnsOf(log, false).at(-1)!.tools.map((t) => t.status)).toEqual(['done'])
  })
})
