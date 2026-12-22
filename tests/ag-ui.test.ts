import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { streamAgUiTurn } from '../server/utils/ag-ui'
import { LlmAbortedError, respond, type BlockHandlers, type RespondOptions, type ToolProvider } from '../server/utils/llm'
import { agUiRun, agUiText, startMockOpenAI, type MockOpenAI } from './support/mock-openai'

let mock: MockOpenAI
beforeAll(async () => { mock = await startMockOpenAI() })
afterAll(() => mock.close())

function recorder() {
  const blocks = new Map<string, { kind: string; tool?: string; text: string; done: boolean }>()
  const spoken: string[] = []
  const handlers: BlockHandlers = {
    onBlockStart: (id, kind, meta) => { blocks.set(id, { kind, text: '', done: false, ...meta }) },
    onBlockDelta: (id, text) => { blocks.get(id)!.text += text },
    onBlockEnd: (id, text) => { Object.assign(blocks.get(id)!, { done: true, ...(text ? { text } : {}) }) },
    onSpeakChunk: (_, text) => { spoken.push(text) },
  }
  return { handlers, spoken, blocks: () => [...blocks.values()] }
}

const options = (extra: Partial<RespondOptions> = {}): RespondOptions => ({
  baseUrl: `${mock.url}/ag-ui`, model: 'persona/butler', user: 'u1', threadId: 'thread-1', streamTurn: streamAgUiTurn, ...extra,
})
const ask = [{ role: 'user' as const, content: 'hi' }]

describe('AG-UI adapter', () => {
  it('streams paragraphs and sends the run the protocol asks for', async () => {
    mock.enqueue({ frames: agUiRun(...agUiText('a', 'One.\n', 'Two.')) })
    const rec = recorder()
    const { finalMessage } = await respond(ask, rec.handlers, options({ locale: 'pl' }))
    expect(finalMessage).toBe('One.\n\nTwo.')
    expect(rec.spoken).toEqual(['One.', 'Two.'])
    expect(mock.requests.at(-1)).toMatchObject({
      threadId: 'thread-1',
      messages: [{ id: 'm1', role: 'user', content: 'hi' }],
      tools: [],
      forwardedProps: { model: 'persona/butler', user: 'u1', metadata: { locale: 'pl' } },
    })
  })

  it("shows the agent's own tool until its result, under the label it gives", async () => {
    mock.enqueue({ frames: agUiRun(
      { type: 'TOOL_CALL_START', toolCallId: 'x', toolCallName: 'home', metadata: { 'persona.label': 'Dimming' } },
      { type: 'TOOL_CALL_END', toolCallId: 'x' },
      { type: 'TOOL_CALL_RESULT', toolCallId: 'x', messageId: 'r', content: '' },
      ...agUiText('a', 'Done.'),
    ) })
    const rec = recorder()
    await respond(ask, rec.handlers, options())
    expect(rec.blocks()[0]).toMatchObject({ kind: 'tool_call', tool: 'Dimming', done: true })
  })

  it("runs butler's tool and sends the result back in a second run", async () => {
    const ran: unknown[] = []
    const tools: ToolProvider = {
      definitions: () => [{ type: 'function', function: { name: 'lamp', description: 'd', parameters: { type: 'object' } } }],
      execute: async (name, args) => { ran.push([name, args]); return 'ok' },
    }
    mock.enqueue(
      { frames: agUiRun(
        { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'lamp' },
        { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"on":' },
        { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: 'true}' },
        { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      ) },
      { frames: agUiRun(...agUiText('a', 'It is on.')) },
    )
    const { finalMessage } = await respond(ask, recorder().handlers, options({ tools }))
    expect(ran).toEqual([['lamp', { on: true }]])
    expect(finalMessage).toBe('It is on.')
    expect((mock.requests.at(-1)!['messages'] as unknown[]).slice(1)).toMatchObject([
      { role: 'assistant', toolCalls: [{ id: 'c1', function: { name: 'lamp', arguments: '{"on":true}' } }] },
      { role: 'tool', toolCallId: 'c1', content: 'ok' },
    ])
  })

  it('at the tool cap still names the tools the history calls, and keeps messages apart', async () => {
    const tools: ToolProvider = {
      definitions: () => [{ type: 'function', function: { name: 'lamp', description: 'd', parameters: { type: 'object' } } }],
      execute: async () => 'ok',
    }
    mock.enqueue(
      { frames: agUiRun(...agUiText('a', 'One.'), ...agUiText('b', 'Two.'), { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'lamp' }) },
      { frames: agUiRun(...agUiText('c', 'Done.')) },
    )
    await respond(ask, recorder().handlers, options({ tools, maxToolIterations: 1 }))
    const last = mock.requests.at(-1) as { tools: Array<{ name: string }>; messages: Array<{ content: string }> }
    expect(last.tools.map((t) => t.name)).toEqual(['lamp'])
    expect(last.messages[1]!.content).toBe('One.\n\nTwo.')
  })

  it('drops the withdrawn reply on a persona reset', async () => {
    mock.enqueue({ frames: agUiRun(
      ...agUiText('a', 'Secret.'),
      { type: 'CUSTOM', name: 'persona.reset', value: { messageIds: ['a'] } },
      ...agUiText('b', 'I cannot.'),
    ) })
    const { finalMessage } = await respond(ask, recorder().handlers, options())
    expect(finalMessage).toBe('I cannot.')
  })

  it('fails on a run error, a refusal and a stream cut short', async () => {
    mock.enqueue(
      { frames: [{ type: 'RUN_STARTED' }, { type: 'RUN_ERROR', message: 'no budget' }] },
      { status: 401, json: { error: { message: 'bad key' } } },
      { frames: [{ type: 'RUN_STARTED' }] },
    )
    await expect(respond(ask, recorder().handlers, options())).rejects.toThrow('no budget')
    await expect(respond(ask, recorder().handlers, options())).rejects.toThrow('401')
    await expect(respond(ask, recorder().handlers, options())).rejects.toThrow('before the run finished')
  })

  it('keeps what was written when the turn is aborted', async () => {
    mock.enqueue({ frames: [{ type: 'TEXT_MESSAGE_CONTENT', messageId: 'a', delta: 'Half a' }], hang: true })
    const controller = new AbortController()
    const rec = recorder()
    const running = respond(ask, { ...rec.handlers, onBlockDelta: () => controller.abort() }, options({ signal: controller.signal }))
    await expect(running).rejects.toSatisfy((err) => err instanceof LlmAbortedError && err.paragraphs[0] === 'Half a')
  })
})
