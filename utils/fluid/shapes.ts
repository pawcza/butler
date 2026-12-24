/* Every shape is the same 24 pieces of liquid tube, so any shape can flow into any other. */

export type Vec3 = [number, number, number]
export type ShapeName = 'ring' | 'tetra' | 'cube' | 'gyro' | Extra
type Extra = 'coil' | 'stack' | 'bars' | 'slab' | 'broken' | 'jack' | 'globe' | 'bulb' | 'grid' | 'glass' | 'knot'
/** What the page can turn: the volume sets the height of the bars. */
export const live = { level: 0.7 }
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

const TAU = Math.PI * 2
type Line = (f: number) => Vec3

/** A circle of radius `r` lying flat at height `y`, or standing and turned by `yaw`. */
const flat = (r: number, y: number): Line => (f) => [r * Math.cos(f * TAU), y, r * Math.sin(f * TAU)]
const upright = (r: number, yaw: number, y = 0): Line => (f) =>
  [r * Math.cos(f * TAU) * Math.cos(yaw), y + r * Math.sin(f * TAU), r * Math.cos(f * TAU) * Math.sin(yaw)]
const straight = (a: Vec3, b: Vec3): Line => (f) => at(a, b, f)

/** `n` pieces in a row along one line, from piece `j`. */
const along = (line: Line, j: number, n: number): Segment => [line(j / n), line((j + 1) / n), line((j + 0.5) / n)]

/** Each extra shape: where piece `i` lies, and how thick it is. */
const EXTRA: Record<Extra, (i: number, t: number) => [Segment, number]> = {
  // three.js's torus knot, wound once round and three times through
  knot: (i) => [along((f) => {
    const u = f * TAU, wide = 0.31 * (2 + Math.cos(3 * u))
    return [wide * Math.cos(u), wide * Math.sin(u), 0.31 * Math.sin(3 * u)]
  }, i, 24), 0.15],
  // history: a spring, wound back through time
  coil: (i) => [along((f) => [0.6 * Math.cos(f * TAU * 3), 0.95 - 1.9 * f, 0.6 * Math.sin(f * TAU * 3)], i, 24), 0.085],
  // chats: a stack of threads, each bobbing on its own
  stack: (i, t) => {
    const k = Math.floor(i / 8)
    return [along(flat([0.62, 0.82, 0.62][k]!, (k - 1) * 0.52 + Math.sin(t * 1.3 + k * 2) * 0.07), i % 8, 8), 0.09]
  },
  // volume: eight columns as tall as it is loud
  bars: (i, t) => {
    const k = Math.floor(i / 3), x = (k - 3.5) * 0.27
    const h = 0.12 + live.level * (0.55 + 0.35 * Math.sin(t * 2.4 + k * 1.1))
    return [along(straight([x, -h, 0], [x, h, 0]), i % 3, 3), 0.092]
  },
  // typing: a key
  slab: (i) => {
    const [a, b, m] = SEGMENTS.cube[i]!
    const press = ([x, y, z]: Vec3): Vec3 => [x * 1.5, y * 0.45, z * 1.1]
    return [[press(a), press(b), press(m)], 0.085]
  },
  // offline: the ring, come apart
  broken: (i, t) => {
    const side = i < 12 ? 1 : -1, gap = 0.2 + 0.1 * Math.sin(t * 2.2)
    const half: Line = (f) => {
      const a = (side > 0 ? -0.5 : 0.5) * Math.PI + (0.06 + 0.88 * f) * Math.PI
      return [0.72 * Math.cos(a) + side * gap, 0.72 * Math.sin(a) + side * 0.08 * Math.sin(t * 1.7), 0]
    }
    return [along(half, i % 12, 12), 0.11]
  },
  // error: three rods through one point, shuddering now and then
  jack: (i, t) => {
    const k = Math.floor(i / 8), end: Vec3 = [0, 0, 0]
    end[k] = 0.92
    const shake = Math.sin(t * 34) * 0.05 * Math.max(0, Math.sin(t * 2.1)) ** 8
    const line = straight([-end[0] + shake, -end[1], -end[2]], [end[0] + shake, end[1], end[2]])
    return [along(line, i % 8, 8), 0.11]
  },
  // search: a globe
  globe: (i) => {
    const k = Math.floor(i / 8)
    return [along(k === 2 ? flat(0.85, 0) : upright(0.85, k * Math.PI / 2), i % 8, 8), 0.06]
  },
  // lights: a bulb, two loops of glass on a threaded base
  bulb: (i) => {
    if (i < 16) return [along(upright(0.58, Math.floor(i / 8) * Math.PI / 2, 0.3), i % 8, 8), 0.07]
    const k = Math.floor((i - 16) / 4)
    return [along(flat(0.3, -0.45 - k * 0.3), (i - 16) % 4, 4), 0.095]
  },
  // calendar: a month of squares
  grid: (i) => {
    const k = Math.floor(i / 3), v = (k % 4) * 0.5 - 0.75
    const line = k < 4 ? straight([-0.75, v, 0], [0.75, v, 0]) : straight([v, -0.75, 0], [v, 0.75, 0])
    return [along(line, i % 3, 3), 0.07]
  },
  // timer: an hourglass
  glass: (i) => {
    if (i < 12) return [along(flat(0.62, i < 6 ? 0.8 : -0.8), i % 6, 6), 0.085]
    const k = Math.floor((i - 12) / 2), a = k / 6 * TAU
    const top: Vec3 = [0.62 * Math.cos(a), 0.8, 0.62 * Math.sin(a)]
    const low: Vec3 = [0.62 * Math.cos(a + 2.6), -0.8, 0.62 * Math.sin(a + 2.6)]
    return [along(straight(top, low), (i - 12) % 2, 2), 0.06]
  },
}

/** How each turns: spin (radians a second, 0 to sway instead) and the tilt towards you. */
const POSE: Record<Extra, [number, number]> = {
  coil: [0.8, 0.3], stack: [0.3, 0.45], bars: [0, 0.2], slab: [0.5, 0.7], broken: [0, 0.3],
  jack: [0.6, 0.55], globe: [0.5, 0.35], bulb: [0.6, 0.2], grid: [0, 0.25], glass: [0.6, 0.25], knot: [0, 0.35],
}

/** Where segment `i` of a shape is at time `t`, turning in space. */
export function place(name: ShapeName, i: number, flip: boolean, t: number): Placed {
  const spin = name === 'cube'
  const yaw = spin ? t * 0.55 : name === 'tetra' ? t * 0.45 : Math.sin(t * 0.33) * 0.5
  const pitch = spin ? 0.55 : (name === 'ring' ? 0.6 : name === 'tetra' ? 0.22 : 0.18) + Math.sin(t * 0.27) * 0.1
  const pose = name in EXTRA ? POSE[name as Extra] : null
  const y0 = pose ? (pose[0] ? t * pose[0] : Math.sin(t * 0.7) * 0.45) : yaw
  const p0 = pose ? pose[1] + Math.sin(t * 0.27) * 0.08 : pitch
  const c = Math.cos(y0), s = Math.sin(y0), C = Math.cos(p0), S = -Math.sin(p0), k = spin ? 1.1 : 1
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

  if (name in EXTRA) {
    const [[a, b, mid], r] = EXTRA[name as Extra](i, t)
    return [turn(flip ? b : a), turn(flip ? a : b), turn(mid), r]
  }

  const [a, b, mid] = SEGMENTS[name as keyof typeof SEGMENTS][i]!
  return [turn(flip ? b : a), turn(flip ? a : b), turn(mid), spin ? 0.09 : name === 'tetra' ? 0.085 : 0.15]
}
