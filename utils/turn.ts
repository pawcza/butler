/* The log as exchanges: what was asked, what Butler did about it, and what it said. */
import type { LogItem } from '~/composables/useVoice'

export interface ToolCall {
  id: string
  name: string
  status: 'busy' | 'done' | 'failed'
}

export interface Turn {
  id: string
  question: LogItem | null
  tools: ToolCall[]
  replies: LogItem[]
}

/**
 * `busy` says the last exchange is still going on: a tool of it with no result yet is still running.
 * Results come back in the order the calls were made.
 */
export function turnsOf(log: readonly LogItem[], busy: boolean): Turn[] {
  const turns: Array<Turn & { answered: number }> = []
  for (const item of log) {
    let turn = turns.at(-1)
    if (item.kind === 'user' || !turn) {
      turn = { id: item.id, question: null, tools: [], replies: [], answered: 0 }
      turns.push(turn)
    }
    if (item.kind === 'user') turn.question = item
    else if (item.kind === 'message') turn.replies.push(item)
    else if (item.kind === 'tool_call') turn.tools.push({ id: item.id, name: item.tool ?? 'tool', status: 'busy' })
    else {
      const call = turn.tools[turn.answered++]
      if (call) call.status = item.text.startsWith('Error:') ? 'failed' : 'done'
    }
  }
  return turns.map(({ answered: _, ...turn }, i) => {
    if (busy && i === turns.length - 1) return turn
    return { ...turn, tools: turn.tools.map((t) => (t.status === 'busy' ? { ...t, status: 'done' as const } : t)) }
  })
}
