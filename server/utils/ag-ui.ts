/**
 * The AG-UI adapter (https://docs.ag-ui.com): `POST` the conversation, read typed events back.
 * `options.baseUrl` is the agent's endpoint itself, as the protocol fixes no path.
 */
import { randomUUID } from 'node:crypto'
import {
  LlmAbortedError, createParagraphChunker, createServerToolTracker, createStallGuard,
  createToolCallAccumulator, readSseEvents,
  type ChatMessage, type ToolDefinition, type TurnStreamer,
} from './llm'
import { createLog } from './log'

const log = createLog('ag-ui')

interface AgUiEvent {
  type?: string
  delta?: unknown
  name?: string
  message?: string
  code?: string
  toolCallId?: string
  toolCallName?: string
  metadata?: Record<string, unknown>
  outcome?: { type?: string }
}

function toMessage(message: ChatMessage, i: number) {
  const id = `m${i + 1}`
  if (message.role === 'tool') return { id, role: 'tool', toolCallId: message.tool_call_id, content: message.content }
  if (message.role === 'assistant' && message.tool_calls) {
    return { id, role: 'assistant', content: message.content, toolCalls: message.tool_calls }
  }
  return { id, role: message.role, content: message.content }
}

const toTool = ({ function: tool }: ToolDefinition) =>
  ({ name: tool.name, description: tool.description, parameters: tool.parameters })

/**
 * At the tool cap the loop offers no tools, but a strict server refuses a history that calls
 * tools the request doesn't list. So those are still named; whatever is asked of them is not run.
 */
function calledTools(messages: ChatMessage[]): ToolDefinition[] {
  const names = new Set(messages.flatMap((m) => (m.role === 'assistant' ? (m.tool_calls ?? []) : [])).map((c) => c.function.name))
  return [...names].map((name) => ({ type: 'function', function: { name, description: name, parameters: { type: 'object' } } }))
}

export const streamAgUiTurn: TurnStreamer = async (messages, tools, handlers, options) => {
  if (options.signal?.aborted) throw new LlmAbortedError()

  const guard = createStallGuard(options)
  const messageId = `msg-${randomUUID().slice(0, 8)}`
  const chunker = createParagraphChunker(messageId, handlers)
  /** Tools the agent runs itself, shown as they run. */
  const serverTools = createServerToolTracker(messageId, handlers)
  const serverCalls = new Set<string>()
  /** Calls to Butler's own tools, by call id, which the loop runs once the run is over. */
  const ours = new Set(tools.map((tool) => tool.function.name))
  const ourCalls = new Map<string, number>()
  let calls = createToolCallAccumulator()
  let text = ''
  let finished = false
  let started = 0

  function startCall(id: string, name: string, label: unknown): void {
    if (ourCalls.has(id) || serverCalls.has(id)) return
    if (ours.has(name)) {
      ourCalls.set(id, started)
      calls.add([{ index: started++, id, function: { name } }])
    } else {
      serverCalls.add(id)
      // tracked by call id, so two calls to one tool end in the right order
      serverTools.handle({ name: id, phase: 'start', label: typeof label === 'string' && label ? label : name })
    }
  }

  function apply(event: AgUiEvent): void {
    const id = event.toolCallId
    const delta = typeof event.delta === 'string' ? event.delta : ''
    switch (event.type) {
      case 'TEXT_MESSAGE_START':
        // one run may hold several messages; keep them apart in the history
        if (text) text += '\n\n'
        break
      case 'TEXT_MESSAGE_CONTENT':
      case 'TEXT_MESSAGE_CHUNK':
        text += delta
        chunker.push(delta)
        break
      case 'TEXT_MESSAGE_END':
        chunker.flush()
        break
      case 'TOOL_CALL_START':
      case 'TOOL_CALL_CHUNK':
      case 'TOOL_CALL_ARGS': {
        if (!id) break
        if (event.toolCallName) startCall(id, event.toolCallName, event.metadata?.['persona.label'])
        const index = ourCalls.get(id)
        if (index !== undefined && delta) calls.add([{ index, id, function: { arguments: delta } }])
        break
      }
      case 'TOOL_CALL_RESULT':
        if (id && serverCalls.has(id)) serverTools.handle({ name: id, phase: 'end', result: (event as { content?: unknown }).content })
        break
      case 'CUSTOM':
        // a persona server withdrew what it had said and starts over
        if (event.name === 'persona.reset') {
          chunker.reset()
          calls = createToolCallAccumulator()
          ourCalls.clear()
          text = ''
        }
        break
      case 'RUN_ERROR':
        throw new Error(`agent run failed: ${event.message ?? event.code ?? 'no reason given'}`)
      case 'RUN_FINISHED':
        if (event.outcome?.type === 'interrupt') {
          throw new Error('the agent is waiting for an approval, which Butler cannot give yet')
        }
        finished = true
        break
    }
  }

  try {
    guard.onActivity()
    const response = await fetch(options.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(options.apiKey ? { Authorization: `Bearer ${options.apiKey}` } : {}),
      },
      body: JSON.stringify({
        threadId: options.threadId ?? messageId,
        runId: randomUUID(),
        protocolVersion: '1.0',
        messages: messages.map(toMessage),
        tools: (tools.length > 0 ? tools : calledTools(messages)).map(toTool),
        context: [],
        state: {},
        forwardedProps: {
          model: options.model,
          ...(options.user ? { user: options.user } : {}),
          ...(options.locale ? { metadata: { locale: options.locale } } : {}),
        },
      }),
      signal: guard.signal,
    })
    guard.onActivity()

    if (!response.ok) {
      const body = await response.text().catch(() => '(no body)')
      throw new Error(`agent ${response.status}: ${body.slice(0, 500)}`)
    }
    if (!response.body) throw new Error('agent returned no body')

    for await (const { data } of readSseEvents(response.body, guard.onActivity)) {
      let event: AgUiEvent
      try {
        event = JSON.parse(data) as AgUiEvent
      } catch {
        log.warn(`skipping unparseable event: ${data.slice(0, 200)}`)
        continue
      }
      apply(event)
    }
    if (!finished) throw new Error('the agent stream ended before the run finished')

    chunker.flush()
    serverTools.closeAll()
    return { text, paragraphs: chunker.paragraphs, toolCalls: calls.finish() }
  } catch (err) {
    chunker.abandon()
    serverTools.closeAll()
    throw guard.failure(err, chunker.paragraphs)
  } finally {
    guard.release()
  }
}
