import { describe, it, expect } from 'vitest'
import { createToolRecord } from '../server/utils/tool-record'
import { turnsOf } from '../utils/turn'
import type { LogItem } from '../composables/useVoice'

describe('createToolRecord', () => {
  it('pairs each call with its own result and caps it', () => {
    const record = createToolRecord()
    record.start('a.call', 'tool_call', 'home__lights')
    record.end('a.call', '{"room":"kitchen"}')
    record.start('srv.call', 'tool_call', 'Checking the house')
    record.end('srv.call', '')
    record.start('a.output', 'tool_output')
    record.end('a.output', 'x'.repeat(9000))
    record.start('m1', 'message')
    record.end('m1', 'Done.')
    const [first, second] = record.list()
    expect(first).toMatchObject({ name: 'home__lights' })
    expect(first!.output).toHaveLength(4000)
    expect(second).toEqual({ name: 'Checking the house' })
  })
})

describe('turnsOf with a call that has no result', () => {
  it('gives a result to the call that shares its id', () => {
    const item = (id: string, kind: LogItem['kind'], text = ''): LogItem => ({ id, kind, text, streaming: false, at: 0, tool: 't' })
    const [turn] = turnsOf([item('s.call', 'tool_call'), item('l.call', 'tool_call'), item('l.output', 'tool_output', 'Error: no')], false)
    expect(turn!.tools.map((t) => [t.status, t.output])).toEqual([['done', ''], ['failed', 'Error: no']])
  })
})
