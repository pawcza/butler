/**
 * A tool call as a person would read it. MCP tools arrive as `<server>__<tool>`; a persona server
 * sends a sentence of its own, which is left alone.
 */
export function toolLabel(name: string): string {
  if (/\s/.test(name)) return name
  return name.split('__').map((part) => part.replace(/[_-]+/g, ' ').trim()).filter(Boolean).join(' · ') || 'tool'
}

export type ToolKind = 'calendar' | 'light' | 'search' | 'timer' | 'other'

/** Picks an icon from the words in a tool's name. */
export function toolKind(name: string): ToolKind {
  const words = name.toLowerCase()
  if (/calendar|event|schedule/.test(words)) return 'calendar'
  if (/light|lamp|turn_(on|off)|brightness/.test(words)) return 'light'
  if (/timer|alarm|remind/.test(words)) return 'timer'
  if (/search|web|fetch|read|page/.test(words)) return 'search'
  return 'other'
}
