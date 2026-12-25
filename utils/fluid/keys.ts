/* The keyboard shape has eight keys and a space bar. A typed letter presses the one nearest to
   where it sits on a real keyboard. */

export const SPACE = 8
/** How far down each key is: 1 as it is struck, back to 0. The last is the space bar. */
export const down: number[] = new Array<number>(SPACE + 1).fill(0)
/** Keys struck since the liquid last looked. */
const struck: number[] = []

/** The key for what was typed; null is something deleted. 0–3 are the upper row, 4–7 the lower. */
export function keyFor(typed: string | null): number {
  if (typed === null) return 3
  const letter = typed.slice(-1).toLowerCase().replace('ł', 'l').normalize('NFD').charAt(0)
  if (/\s/.test(letter)) return SPACE
  for (const [row, keys] of [[0, 'qwertyuiop'], [0, '1234567890'], [1, 'asdfghjkl'], [1, 'zxcvbnm']] as const) {
    const at = keys.indexOf(letter)
    if (at !== -1) return row * 4 + Math.floor((at * 4) / keys.length)
  }
  return 7
}

export function strike(key: number): void {
  down[key] = 1
  struck.push(key)
}

export const takeStruck = (): number[] => struck.splice(0)

/** Keys come back up. */
export function release(dt: number): void {
  for (let key = 0; key < down.length; key++) down[key]! *= Math.exp(-7 * dt)
}
