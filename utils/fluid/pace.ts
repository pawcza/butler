/*
 * Holds the frame rate by trading resolution for it: a phone's graphics chip can't be asked how fast it
 * is, so the time between frames is watched and the picture made smaller until the frames keep up.
 */

/** No screen needs the liquid drawn more often than this: 120 Hz draws 60, 90 Hz draws 90. */
export const MIN_FRAME_MS = 10
/** Slower than this between frames, and 60 a second is being missed. */
const TOO_SLOW_MS = 18.5
/** Frames judged together. */
const WINDOW = 30
/** Good windows in a row before trying a sharper picture. */
const CALM_WINDOWS = 10
export const MIN_SCALE = 0.5

export function createPace() {
  let scale = 1
  /** What the last window took on average, in frames a second. */
  let fps = 0
  let times: number[] = []
  let calm = 0
  /** A sharper picture that turned out too slow is not tried again. */
  let ceiling = 1
  let trying = false

  return {
    get scale(): number { return scale },
    get fps(): number { return fps },
    /** Takes the milliseconds since the last drawn frame. */
    frame(ms: number): void {
      // a hidden tab or a stalled page says nothing about the chip
      if (ms <= 0 || ms > 250) return
      times.push(ms)
      if (times.length < WINDOW) return
      // the middle one: a single hitch is not a slow chip
      const middle = times.sort((a, b) => a - b)[WINDOW >> 1]!
      fps = Math.round(1000 / middle)
      times = []
      if (middle > TOO_SLOW_MS) {
        if (trying) ceiling = scale * 0.92
        // far off target, take a bigger step
        scale = Math.max(MIN_SCALE, scale * (middle > 25 ? 0.75 : 0.88))
        calm = 0
        trying = false
      } else if (++calm >= CALM_WINDOWS) {
        const next = Math.min(ceiling, scale * 1.08)
        trying = next > scale
        scale = next
        calm = 0
      }
    },
  }
}
