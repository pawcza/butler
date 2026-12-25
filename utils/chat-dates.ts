/** How the chats list groups and dates its entries, by calendar day in the viewer's zone. */

export type ChatGroup = 'Today' | 'Yesterday' | 'This week' | 'Earlier'

const day = (date: Date): number => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' })
const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

export const timeOfDay = (date: Date): string => clock.format(date)

export function chatGroup(date: Date, now: Date = new Date()): ChatGroup {
  const ago = day(now) - day(date)
  if (ago <= 0) return 'Today'
  if (ago === 1) return 'Yesterday'
  return ago < 7 ? 'This week' : 'Earlier'
}

export function chatStamp(date: Date, now: Date = new Date()): string {
  const group = chatGroup(date, now)
  if (group === 'Today' || group === 'Yesterday') return clock.format(date)
  return group === 'This week' ? weekday.format(date) : short.format(date)
}

const dated = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/** When a message was said, day and time: "Today 14:14", "Yesterday 19:40", "3 Dec 08:12". */
export function messageStamp(date: Date, now: Date = new Date()): string {
  const ago = day(now) - day(date)
  const on = ago <= 0 ? 'Today' : ago === 1 ? 'Yesterday' : date.getFullYear() === now.getFullYear() ? short.format(date) : dated.format(date)
  return `${on} ${timeOfDay(date)}`
}
