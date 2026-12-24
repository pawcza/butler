/*
 * A WebSocket that stays up. It reconnects by itself, pings so that proxies don't cut a quiet
 * connection, and gives up on one that stops answering (a phone that changed network, a slept laptop).
 */

/** Well under the idle limits of the proxies in the way (about 100 s). */
export const PING_EVERY_MS = 25_000
/** How long a ping, or a new connection, may go unanswered. */
export const ANSWER_WITHIN_MS = 10_000
const FIRST_RETRY_MS = 500
const LAST_RETRY_MS = 10_000

export interface LiveSocketHandlers {
  onOpen: () => void
  /** The connection is gone; another attempt is already on its way. */
  onClose: () => void
  onMessage: (ev: MessageEvent) => void
}

export interface LiveSocket {
  /** The open socket, or null while there is none. */
  current: () => WebSocket | null
  /** Look now: reconnect at once if down, ping if up. For when the page or the network comes back. */
  check: () => void
  close: () => void
}

export function createLiveSocket(open: () => WebSocket, handlers: LiveSocketHandlers): LiveSocket {
  let socket: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let beat: ReturnType<typeof setTimeout> | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined
  let delay = FIRST_RETRY_MS
  let done = false

  function connect(): void {
    clearTimeout(retry)
    retry = undefined
    const next = open()
    socket = next
    deadline = setTimeout(lost, ANSWER_WITHIN_MS)
    next.onopen = () => {
      clearTimeout(deadline)
      deadline = undefined
      delay = FIRST_RETRY_MS
      beat = setTimeout(ping, PING_EVERY_MS)
      handlers.onOpen()
    }
    next.onmessage = (ev) => {
      clearTimeout(deadline)
      deadline = undefined
      handlers.onMessage(ev)
    }
    next.onclose = lost
  }

  /** Lets go of the socket without waiting for it: a dead one can take minutes to report closing. */
  function drop(): void {
    clearTimeout(beat)
    clearTimeout(deadline)
    deadline = undefined
    if (!socket) return
    socket.onopen = socket.onmessage = socket.onclose = null
    socket.close()
    socket = null
  }

  function lost(): void {
    drop()
    handlers.onClose()
    retry = setTimeout(connect, delay)
    delay = Math.min(delay * 2, LAST_RETRY_MS)
  }

  function ping(): void {
    clearTimeout(beat)
    if (!socket || socket.readyState !== 1) return
    socket.send(JSON.stringify({ type: 'ping' }))
    deadline ??= setTimeout(lost, ANSWER_WITHIN_MS)
    beat = setTimeout(ping, PING_EVERY_MS)
  }

  connect()

  return {
    current: () => (socket?.readyState === 1 ? socket : null),
    check() {
      if (done) return
      if (retry !== undefined) connect()
      else ping()
    },
    close() {
      done = true
      clearTimeout(retry)
      drop()
    },
  }
}
