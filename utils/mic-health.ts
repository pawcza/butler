/*
 * Whether an open microphone still delivers sound. A phone or laptop that slept, a backgrounded tab or
 * an unplugged device can leave the stream in place but dead, and it then records silence for good.
 */

/** No frame for this long means the capture worklet has stopped running. */
export const STALLED_AFTER_MS = 1500
/** This many frames of exact zeros in a row (~100 ms each): a real microphone always has some noise. */
export const SILENT_AFTER_FRAMES = 50

type Tracks = ReadonlyArray<{ readyState: string }>

export function createMicHealth(now: () => number = () => performance.now()) {
  let lastFrameAt = 0
  let silent = 0
  /** No frames for a while: the microphone, or only a paused audio context. */
  const stalled = (): boolean => now() - lastFrameAt > STALLED_AFTER_MS
  /** Certainly dead, whatever the audio context is doing. */
  const gone = (tracks: Tracks): boolean => tracks.every((t) => t.readyState === 'ended') || silent >= SILENT_AFTER_FRAMES
  return {
    opened(): void {
      lastFrameAt = now()
      silent = 0
    },
    frame(pcm: Int16Array): void {
      lastFrameAt = now()
      silent = pcm.some((v) => v !== 0) ? 0 : silent + 1
    },
    stalled,
    gone,
    dead(tracks: Tracks): boolean {
      return gone(tracks) || stalled()
    },
  }
}
