import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ANSWER_WITHIN_MS, PING_EVERY_MS, createLiveSocket } from '../utils/live-socket'

class FakeSocket {
  readyState = 0
  sent: string[] = []
  closed = false
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((ev: unknown) => void) | null = null
  send(data: string): void { this.sent.push(data) }
  close(): void { this.closed = true; this.readyState = 3 }
  accept(): void { this.readyState = 1; this.onopen?.() }
}

function setup() {
  const sockets: FakeSocket[] = []
  const handlers = { onOpen: vi.fn(), onClose: vi.fn(), onMessage: vi.fn() }
  const live = createLiveSocket(() => {
    const socket = new FakeSocket()
    sockets.push(socket)
    return socket as unknown as WebSocket
  }, handlers)
  const last = (): FakeSocket => sockets[sockets.length - 1]!
  return { sockets, handlers, live, last }
}

describe('live socket', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('reconnects after a drop, waiting longer each time', () => {
    const { sockets, handlers, last } = setup()
    last().accept()
    last().onclose!()
    expect(handlers.onClose).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(500)
    expect(sockets).toHaveLength(2)
    last().onclose!()
    vi.advanceTimersByTime(999)
    expect(sockets).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(sockets).toHaveLength(3)
  })

  it('pings a quiet connection and keeps it while it answers', () => {
    const { sockets, last } = setup()
    last().accept()
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(PING_EVERY_MS)
      last().onmessage!({})
    }
    expect(last().sent).toHaveLength(4)
    expect(sockets).toHaveLength(1)
  })

  it('replaces a connection that stops answering', () => {
    const { sockets, handlers, last } = setup()
    last().accept()
    vi.advanceTimersByTime(PING_EVERY_MS + ANSWER_WITHIN_MS + 500)
    expect(sockets[0]!.closed).toBe(true)
    expect(handlers.onClose).toHaveBeenCalledTimes(1)
    expect(sockets).toHaveLength(2)
  })

  it('gives up on an attempt that never opens', () => {
    const { sockets } = setup()
    vi.advanceTimersByTime(ANSWER_WITHIN_MS + 500)
    expect(sockets).toHaveLength(2)
  })

  it('retries at once when asked, and stops for good when closed', () => {
    const { sockets, live, last } = setup()
    last().accept()
    last().onclose!()
    live.check()
    expect(sockets).toHaveLength(2)
    live.close()
    live.check()
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(2)
  })
})
