import { randomUUID } from 'node:crypto'
import type { BlockKind } from '~/shared/types'
import { truncatePreview } from '~/shared/text'
import { createLog } from './log'

const log = createLog('llm')

/** Roughly 6k tokens. Local models often run with small context windows. */
const MAX_HISTORY_CHARS = 24_000
const STALL_TIMEOUT_MS = 120_000
const DEFAULT_MAX_TOOL_ITERATIONS = 8

export interface BlockHandlers {
  onBlockStart: (blockId: string, kind: BlockKind, meta: { tool?: string }) => void
  onBlockDelta: (blockId: string, text: string) => void
  onBlockEnd: (blockId: string, text: string) => void
  /**
   * Fires when a message block is complete and ready to be spoken: `text` is the block's full text,
   * exactly as `onBlockEnd` gave it, so character ranges into it match what the client shows.
   * The pipeline uses this to synthesize TTS as the model streams instead of waiting for the full turn.
   */
  onSpeakChunk: (blockId: string, text: string) => void
}

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface ToolDefinition {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

/** What the tool loop needs from a tool source. MCP is the only implementation today. */
export interface ToolProvider {
  definitions: () => ToolDefinition[]
  execute: (name: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<string>
}

export interface RespondOptions {
  baseUrl: string
  model: string
  apiKey?: string | undefined
  tools?: ToolProvider
  maxToolIterations?: number
  signal?: AbortSignal
  /** Give up if the server sends nothing for this long. Any byte counts, including keepalives. */
  stallTimeoutMs?: number
  /** Sent as the OpenAI `user` field: an opaque, stable id for whoever is asking. Never a name or email. */
  user?: string
  /** Sent as `metadata.locale`. Servers that don't know the field ignore it. */
  locale?: string
  /**
   * Sends `x-persona-events: 1`: a persona server then adds its named events (tool activity, reset)
   * to the stream. Without it the stream is plain OpenAI.
   */
  personaEvents?: boolean
  /** How one call to the brain is made. The default is a streaming `/chat/completions`. */
  streamTurn?: TurnStreamer
  /** The conversation's id, for brains that take one. */
  threadId?: string
}

/** What one call to the brain produced: its words, and the tools it wants Butler to run. */
export interface Turn {
  text: string
  paragraphs: string[]
  toolCalls: ToolCall[]
}

/**
 * The adapter between Butler and a brain protocol: one request, its text streamed into blocks, the
 * brain's own tool activity shown, and the calls to Butler's tools handed back to the loop.
 * Throws `LlmAbortedError` when the signal aborts it.
 */
export type TurnStreamer = (
  messages: ChatMessage[],
  tools: ToolDefinition[],
  handlers: BlockHandlers,
  options: RespondOptions,
) => Promise<Turn>

export class LlmAbortedError extends Error {
  /** The message paragraphs the model had finished or begun when it was cut off, in order. */
  readonly paragraphs: readonly string[]

  constructor(paragraphs: readonly string[] = []) {
    super('LLM request aborted')
    this.name = 'LlmAbortedError'
    this.paragraphs = paragraphs
  }
}

/** One entry of `delta.tool_calls`. Everything but the fragments themselves is optional in the wild. */
export interface ToolCallDelta {
  index?: number
  id?: string
  function?: { name?: string; arguments?: unknown }
}

interface CompletionChunk {
  choices?: Array<{
    /** Streaming servers send `delta`; a server that ignored `stream: true` sends `message`. */
    delta?: { content?: string | null; tool_calls?: ToolCallDelta[] | null }
    message?: { content?: string | null; tool_calls?: ToolCallDelta[] | null }
    finish_reason?: string | null
  }>
  error?: { message?: string } | string
}

/** One frame of a server-sent event stream. `event` is empty for the standard unnamed frames. */
export interface SseEvent {
  event: string
  data: string
}

/**
 * Yields every `data:` frame of a server-sent event stream with its event name, stopping at
 * an unnamed `[DONE]`. Comment lines (`: keepalive`, `: queued 2 ahead`) are skipped.
 */
export async function* readSseEvents(
  body: ReadableStream<Uint8Array>,
  onActivity: () => void = () => {},
): AsyncGenerator<SseEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let eventName = ''

  function* drain(lines: string[]): Generator<SseEvent> {
    for (const raw of lines) {
      const line = raw.trim()
      if (!line) {
        eventName = ''
      } else if (line.startsWith('event:')) {
        eventName = line.slice(6).trim()
      } else if (line.startsWith('data:')) {
        yield { event: eventName, data: line.slice(5).trim() }
      }
    }
  }

  const isDone = (frame: SseEvent): boolean => (!frame.event || frame.event === 'message') && frame.data === '[DONE]'

  try {
    while (true) {
      const { done, value } = await reader.read()
      onActivity()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const frame of drain(lines)) {
        if (isDone(frame)) return
        yield frame
      }
    }
    for (const frame of drain([buffer])) {
      if (!isDone(frame)) yield frame
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

/**
 * Yields each unnamed `data:` payload of a server-sent event stream, stopping at `[DONE]`.
 * Named events are skipped: extensions some servers add to the standard chunks.
 */
export async function* readSse(
  body: ReadableStream<Uint8Array>,
  onActivity: () => void = () => {},
): AsyncGenerator<string> {
  for await (const { event, data } of readSseEvents(body, onActivity)) {
    if (!event || event === 'message') yield data
  }
}

/**
 * Splits streamed message text on runs of `\n` into one block per paragraph, so each
 * paragraph can be shown and spoken as soon as it is complete.
 */
export function createParagraphChunker(messageId: string, handlers: BlockHandlers) {
  let index = 0
  let blockId = ''
  let current = ''
  const paragraphs: string[] = []

  function endBlock(): string {
    handlers.onBlockEnd(blockId, current)
    const trimmed = current.trim()
    if (trimmed) paragraphs.push(trimmed)
    blockId = ''
    current = ''
    return trimmed
  }

  function close(): void {
    if (!blockId) return
    const id = blockId
    const full = current
    if (endBlock()) handlers.onSpeakChunk(id, full)
  }

  function append(part: string): void {
    if (!blockId) {
      // Whitespace between paragraphs must not open an empty bubble.
      if (!part.trim()) return
      index += 1
      blockId = `${messageId}.${index}`
      handlers.onBlockStart(blockId, 'message', {})
    }
    current += part
    handlers.onBlockDelta(blockId, part)
  }

  return {
    push(delta: string): void {
      delta.replace(/\r/g, '').split(/\n+/).forEach((part, i) => {
        if (i > 0) close()
        if (part) append(part)
      })
    },
    /** End of a message: the last paragraph had no trailing newline. */
    flush: close,
    /** The turn failed: end the open block so it stops streaming in the UI, but don't speak it. */
    abandon(): void {
      if (blockId) endBlock()
    },
    /**
     * The server started the message over. Paragraphs already shown and spoken can't be taken back,
     * but the open one is ended unspoken and nothing so far counts towards the stored reply.
     */
    reset(): void {
      if (blockId) endBlock()
      paragraphs.length = 0
    },
    paragraphs,
  }
}

/**
 * Reassembles tool calls from stream deltas. Servers disagree on nearly everything here:
 * a call may be split across many chunks or arrive whole, `id` is only on the first
 * fragment, some omit `index` or reuse index 0 for every call, and some send arguments
 * as an object instead of a JSON string.
 */
export function createToolCallAccumulator() {
  interface Pending { id: string; name: string; args: string }
  const calls: Pending[] = []
  const byIndex = new Map<number, Pending>()

  return {
    add(deltas: ToolCallDelta[]): void {
      for (const delta of deltas) {
        let call = delta.index !== undefined ? byIndex.get(delta.index) : calls.at(-1)
        if (!call || (delta.id && call.id && delta.id !== call.id)) {
          call = { id: '', name: '', args: '' }
          calls.push(call)
          if (delta.index !== undefined) byIndex.set(delta.index, call)
        }
        if (delta.id) call.id = delta.id
        const name = delta.function?.name
        if (name && name !== call.name) call.name += name
        const args = delta.function?.arguments
        if (typeof args === 'string') call.args += args
        else if (args !== undefined && args !== null) call.args = JSON.stringify(args)
      }
    },
    finish(): ToolCall[] {
      return calls
        .filter((call) => call.name)
        .map((call) => ({
          id: call.id || `call_${randomUUID()}`,
          type: 'function' as const,
          function: { name: call.name, arguments: call.args },
        }))
    },
  }
}

/**
 * A server that runs tools itself can announce them as named SSE events. They are shown like local
 * tool calls, as a call block that spins until its `end`. Anything malformed is ignored.
 */
const TOOL_ACTIVITY_EVENT = 'persona.tool_activity'
/** The server discarded what it streamed so far and starts the message over. */
const RESET_EVENT = 'persona.reset'
const MAX_TOOL_LABEL_CHARS = 120

export function createServerToolTracker(idPrefix: string, handlers: BlockHandlers) {
  /** Open block ids per tool name, oldest first, so overlapping calls to one tool close in order. */
  const open = new Map<string, string[]>()
  let count = 0

  return {
    handle(data: unknown): void {
      if (typeof data !== 'object' || data === null) return
      const { name, phase, label, result } = data as Record<string, unknown>
      if (typeof name !== 'string' || !name) return
      if (phase === 'start') {
        count += 1
        const blockId = `${idPrefix}-srv${count}.call`
        const shown = typeof label === 'string' && label.trim() ? label.trim() : name
        handlers.onBlockStart(blockId, 'tool_call', { tool: shown.slice(0, MAX_TOOL_LABEL_CHARS) })
        open.set(name, [...(open.get(name) ?? []), blockId])
      } else if (phase === 'end') {
        const blockId = open.get(name)?.shift()
        if (!blockId) return
        handlers.onBlockEnd(blockId, '')
        // a server may say what its tool returned
        if (typeof result === 'string' && result) {
          const output = blockId.replace(/\.call$/, '.output')
          handlers.onBlockStart(output, 'tool_output', {})
          handlers.onBlockEnd(output, result)
        }
      }
    },
    /** The stream is over: whatever never got its `end` must stop spinning. */
    closeAll(): void {
      for (const ids of open.values()) for (const id of ids) handlers.onBlockEnd(id, '')
      open.clear()
    },
  }
}

function chunkError(chunk: CompletionChunk): string | null {
  if (!chunk.error) return null
  return typeof chunk.error === 'string' ? chunk.error : (chunk.error.message ?? JSON.stringify(chunk.error))
}

/** Aborts a request when the turn is aborted, or when the server has gone quiet for too long. */
export function createStallGuard(options: RespondOptions) {
  const stallTimeoutMs = options.stallTimeoutMs ?? STALL_TIMEOUT_MS
  const controller = new AbortController()
  let stalled = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const onOuterAbort = (): void => controller.abort()
  options.signal?.addEventListener('abort', onOuterAbort, { once: true })

  return {
    signal: controller.signal,
    /** Any byte from the server restarts the clock. */
    onActivity(): void {
      clearTimeout(timer)
      timer = setTimeout(() => {
        stalled = true
        controller.abort()
      }, stallTimeoutMs)
    },
    /** What to throw for a request that failed. */
    failure(err: unknown, paragraphs: readonly string[]): unknown {
      if (options.signal?.aborted) return new LlmAbortedError([...paragraphs])
      if (stalled) return new Error(`LLM stalled: nothing received for ${Math.round(stallTimeoutMs / 1000)}s`)
      return err
    },
    release(): void {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onOuterAbort)
    },
  }
}

/** One model call: streams message text into blocks and collects any tool calls. */
async function streamTurn(
  messages: ChatMessage[],
  tools: ToolDefinition[],
  handlers: BlockHandlers,
  options: RespondOptions,
): Promise<Turn> {
  if (options.signal?.aborted) throw new LlmAbortedError()

  const guard = createStallGuard(options)
  const { onActivity } = guard

  const messageId = `msg-${randomUUID().slice(0, 8)}`
  const chunker = createParagraphChunker(messageId, handlers)
  const serverTools = createServerToolTracker(messageId, handlers)
  let toolCalls = createToolCallAccumulator()
  let text = ''

  function apply(chunk: CompletionChunk): void {
    const error = chunkError(chunk)
    if (error) throw new Error(`LLM stream error: ${error}`)
    const choice = chunk.choices?.[0]
    const delta = choice?.delta ?? choice?.message
    if (delta?.content) {
      text += delta.content
      chunker.push(delta.content)
    }
    if (delta?.tool_calls) toolCalls.add(delta.tool_calls)
    if (choice?.finish_reason === 'error') throw new Error('LLM stream error: the server reported a failed turn')
  }

  function applyNamed(event: string, data: string): void {
    if (event === RESET_EVENT) {
      chunker.reset()
      toolCalls = createToolCallAccumulator()
      text = ''
    } else if (event === TOOL_ACTIVITY_EVENT) {
      try {
        serverTools.handle(JSON.parse(data))
      } catch {
        log.warn(`skipping unparseable ${event}: ${data.slice(0, 200)}`)
      }
    }
  }

  try {
    onActivity()
    const response = await fetch(`${options.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(options.apiKey ? { Authorization: `Bearer ${options.apiKey}` } : {}),
        ...(options.personaEvents ? { 'x-persona-events': '1' } : {}),
      },
      body: JSON.stringify({
        model: options.model,
        messages,
        stream: true,
        ...(options.user ? { user: options.user } : {}),
        ...(options.locale ? { metadata: { locale: options.locale } } : {}),
        ...(tools.length > 0 ? { tools } : {}),
      }),
      signal: guard.signal,
    })
    onActivity()

    if (!response.ok) {
      const body = await response.text().catch(() => '(no body)')
      throw new Error(`LLM ${response.status}: ${body.slice(0, 500)}`)
    }
    if (!response.body) throw new Error('LLM returned no body')

    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      for await (const { event, data } of readSseEvents(response.body, onActivity)) {
        if (event && event !== 'message') {
          applyNamed(event, data)
          continue
        }
        let chunk: CompletionChunk
        try {
          chunk = JSON.parse(data) as CompletionChunk
        } catch {
          log.warn(`skipping unparseable chunk: ${data.slice(0, 200)}`)
          continue
        }
        apply(chunk)
      }
    } else {
      apply((await response.json()) as CompletionChunk)
    }

    chunker.flush()
    serverTools.closeAll()
    return { text, paragraphs: chunker.paragraphs, toolCalls: toolCalls.finish() }
  } catch (err) {
    chunker.abandon()
    serverTools.closeAll()
    throw guard.failure(err, chunker.paragraphs)
  } finally {
    guard.release()
  }
}

async function runToolCall(
  call: ToolCall,
  tools: ToolProvider,
  handlers: BlockHandlers,
  signal: AbortSignal,
): Promise<string> {
  const { name, arguments: rawArgs } = call.function
  const blockId = `tool-${randomUUID().slice(0, 8)}`
  handlers.onBlockStart(`${blockId}.call`, 'tool_call', { tool: name })
  handlers.onBlockEnd(`${blockId}.call`, rawArgs)
  handlers.onBlockStart(`${blockId}.output`, 'tool_output', {})

  let output: string
  try {
    const parsed: unknown = rawArgs.trim() ? JSON.parse(rawArgs) : {}
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('tool arguments must be a JSON object')
    }
    output = await tools.execute(name, parsed as Record<string, unknown>, signal)
  } catch (err) {
    // The model gets the failure as the tool result, so it can recover or explain it.
    output = `Error: ${err instanceof Error ? err.message : String(err)}`
    log.warn(`tool ${name} failed: ${output}`)
  }

  handlers.onBlockEnd(`${blockId}.output`, output)
  return output
}

/**
 * Runs one assistant response: model, tool calls, execute, feed results back, model again.
 * Once the iteration cap is reached the model is called without tools, so it has to answer.
 */
export async function respond(
  messages: ChatMessage[],
  handlers: BlockHandlers,
  options: RespondOptions,
): Promise<{ finalMessage: string }> {
  const t0 = performance.now()
  const conversation = [...messages]
  const paragraphs: string[] = []
  const definitions = options.tools?.definitions() ?? []
  const maxIterations = options.maxToolIterations ?? DEFAULT_MAX_TOOL_ITERATIONS
  const signal = options.signal ?? new AbortController().signal

  for (let iteration = 0; ; iteration++) {
    const tools = iteration < maxIterations ? definitions : []
    log.info(`POST ${options.baseUrl}${options.streamTurn ? '' : '/chat/completions'} model=${options.model} messages=${conversation.length} tools=${tools.length}`)
    let turn: Turn
    try {
      turn = await (options.streamTurn ?? streamTurn)(conversation, tools, handlers, options)
    } catch (err) {
      // an interrupted turn keeps what earlier model calls of it had already written
      throw err instanceof LlmAbortedError ? new LlmAbortedError([...paragraphs, ...err.paragraphs]) : err
    }
    paragraphs.push(...turn.paragraphs)

    if (tools.length === 0 || turn.toolCalls.length === 0 || !options.tools) break

    conversation.push({ role: 'assistant', content: turn.text, tool_calls: turn.toolCalls })
    for (const call of turn.toolCalls) {
      // an interrupted turn starts no further tool call
      if (signal.aborted) throw new LlmAbortedError([...paragraphs])
      const content = await runToolCall(call, options.tools, handlers, signal)
      if (signal.aborted) throw new LlmAbortedError([...paragraphs])
      conversation.push({ role: 'tool', tool_call_id: call.id, content })
    }
  }

  const finalMessage = paragraphs.join('\n\n')
  log.info(`done in ${Math.round(performance.now() - t0)}ms → "${truncatePreview(finalMessage, 200)}"`)
  return { finalMessage }
}

/**
 * Builds the request for a new user turn. Chat completions is stateless, so the history
 * goes along each time: as many recent turns as fit, always starting on a user message.
 * A failed turn leaves two user messages in a row, which strict servers reject, so
 * neighbours with the same role are merged.
 */
export function buildMessages(
  history: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>,
  userText: string,
  systemPrompt?: string,
  maxChars: number = MAX_HISTORY_CHARS,
): ChatMessage[] {
  const recent: Array<{ role: 'user' | 'assistant'; content: string }> = [{ role: 'user', content: userText }]
  let used = userText.length
  for (let i = history.length - 1; i >= 0; i--) {
    const item = history[i]
    if (!item) continue
    used += item.content.length
    if (used > maxChars) break
    recent.unshift({ role: item.role, content: item.content })
  }
  while (recent[0]?.role === 'assistant') recent.shift()

  const merged: ChatMessage[] = systemPrompt?.trim() ? [{ role: 'system', content: systemPrompt }] : []
  for (const item of recent) {
    const last = merged.at(-1)
    if (last?.role === item.role) last.content += `\n\n${item.content}`
    else merged.push({ ...item })
  }
  return merged
}
