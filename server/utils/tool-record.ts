import type { BlockKind, StoredTool } from '~/shared/types'

/** More than this of one result is not worth keeping or reading. */
const MAX_OUTPUT_CHARS = 4000

/** A call and its result are two blocks that share an id but for this ending. */
const stem = (blockId: string): string => blockId.replace(/\.(call|output)$/, '')

/** Notes the tools of one turn, from the blocks as they pass, to be stored with the reply. */
export function createToolRecord() {
  const calls = new Map<string, StoredTool>()
  return {
    start(blockId: string, kind: BlockKind, tool?: string): void {
      if (kind === 'tool_call') calls.set(stem(blockId), { name: tool ?? 'tool' })
    },
    end(blockId: string, text: string): void {
      const call = blockId.endsWith('.output') ? calls.get(stem(blockId)) : undefined
      if (call) call.output = text.slice(0, MAX_OUTPUT_CHARS)
    },
    list: (): StoredTool[] => [...calls.values()],
  }
}
