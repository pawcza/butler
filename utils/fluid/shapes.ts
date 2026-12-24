/* Every shape is the same 24 pieces of liquid tube, so any shape can flow into any other. */

export type Vec3 = [number, number, number]
export type ShapeName = 'ring' | 'tetra' | 'cube' | 'gyro' | 'knot'
/** A piece at rest: its two ends, the point its middle passes through, and its thickness. */
export type Placed = [Vec3, Vec3, Vec3, number]
/** Two ends and the midpoint. */
type Segment = [Vec3, Vec3, Vec3]

export const PIECES = 24

const at = (p: Vec3, q: Vec3, t: number): Vec3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]
export const distance = (p: Vec3, q: Vec3): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

/** Cuts equal-length straight edges into `PIECES` segments, the same number on each. */
function edges(list: Array<[Vec3, Vec3]>): Segment[] {
  const per = PIECES / list.length
  return list.flatMap(([a, b]) =>
    Array.from({ length: per }, (_, i): Segment => [at(a, b, i / per), at(a, b, (i + 1) / per), at(a, b, (i + 0.5) / per)]))
}

const RING_RADIUS = 0.78
const onRing = (t: number): Vec3 => [RING_RADIUS * Math.cos(t * Math.PI * 2), RING_RADIUS * Math.sin(t * Math.PI * 2), 0]
const ring: Segment[] = Array.from({ length: PIECES }, (_, i) => [onRing(i / PIECES), onRing((i + 1) / PIECES), onRing((i + 0.5) / PIECES)])

const H = 0.5
const V: Vec3[] = [[-H, -H, -H], [H, -H, -H], [H, -H, H], [-H, -H, H], [-H, H, -H], [H, H, -H], [H, H, H], [-H, H, H]]
const cube = edges([[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]
  .map(([a, b]) => [V[a!]!, V[b!]!]))

const T: Vec3[] = [[0, 1.02, 0], ...[0, 1, 2].map((k): Vec3 => [0.96 * Math.sin(k * 2.0944), -0.36, 0.96 * Math.cos(k * 2.0944)])]
const tetra = edges([[0, 1], [0, 2], [0, 3], [1, 2], [2, 3], [3, 1]].map(([a, b]) => [T[a!]!, T[b!]!]))

const SEGMENTS = { ring, tetra, cube }

/** Where segment `i` of a shape is at time `t`, turning in space. */
export function place(name: ShapeName, i: number, flip: boolean, t: number): Placed {
  const spin = name === 'cube'
  const yaw = spin ? t * 0.55 : name === 'tetra' ? t * 0.45 : Math.sin(t * 0.33) * 0.5
  const pitch = spin ? 0.55 : (name === 'ring' ? 0.6 : name === 'knot' ? 0.35 : name === 'tetra' ? 0.22 : 0.18) + Math.sin(t * 0.27) * 0.1
  const c = Math.cos(yaw), s = Math.sin(yaw), C = Math.cos(pitch), S = -Math.sin(pitch), k = spin ? 1.1 : 1
  const turn = ([x, y, z]: Vec3): Vec3 => {
    const x1 = (x * c + z * s) * k, z1 = (z * c - x * s) * k, y1 = y * k
    return [x1, y1 * C - z1 * S, y1 * S + z1 * C]
  }

  // three rings, each turning on its own axes
  if (name === 'gyro') {
    const which = Math.floor(i / 8)
    const radius = [0.92, 0.7, 0.49][which]!
    const spinX = [t * 0.4, 0.9, t * 0.7][which]!
    const spinY = [0.3, t * 0.5, t * 0.3][which]!
    const point = (f: number): Vec3 => {
      const a = (i % 8 + f) / 8 * Math.PI * 2, x = radius * Math.cos(a), y = radius * Math.sin(a)
      const y1 = y * Math.cos(spinX), z1 = y * Math.sin(spinX)
      return turn([x * Math.cos(spinY) + z1 * Math.sin(spinY), y1, z1 * Math.cos(spinY) - x * Math.sin(spinY)])
    }
    return [point(flip ? 1 : 0), point(flip ? 0 : 1), point(0.5), 0.066]
  }

  if (name === 'knot') {
    // a torus knot, once round and three times through, swaying towards you
    const point = (f: number): Vec3 => {
      const u = f * Math.PI * 2, wide = 0.31 * (2 + Math.cos(3 * u))
      return turn([wide * Math.cos(u), wide * Math.sin(u), 0.31 * Math.sin(3 * u)])
    }
    const from = i / PIECES, to = (i + 1) / PIECES
    return [point(flip ? to : from), point(flip ? from : to), point((i + 0.5) / PIECES), 0.15]
  }

  const [a, b, mid] = SEGMENTS[name][i]!
  return [turn(flip ? b : a), turn(flip ? a : b), turn(mid), spin ? 0.09 : name === 'tetra' ? 0.085 : 0.15]
}
