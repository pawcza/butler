/* Draws the liquid behind the page and keeps it moving. */
import { Pieces } from './pieces'
import { MIN_FRAME_MS, createPace } from './pace'
import { FLUID, PAPER, VERT } from './shader'
import { PIECES, distance, type ShapeName, type Vec3 } from './shapes'
import { MAX_DROPS, Swarm, type FluidState, type Stage } from './swarm'
import { TILE, fillTiles } from './tiles'
import { MOBILE_QUERY } from '../consts'

/** Each state has a shape and an ink. */
export const LOOK: Record<FluidState, { shape: ShapeName; ink: Vec3; tint: Vec3 }> = {
  IDLE: { shape: 'ring', ink: rgb('#040405'), tint: rgb('#dfe6ee') },
  LISTENING: { shape: 'tetra', ink: rgb('#08152b'), tint: rgb('#d3deee') },
  THINKING: { shape: 'cube', ink: rgb('#22160a'), tint: rgb('#eee5d3') },
  SPEAKING: { shape: 'gyro', ink: rgb('#260a0c'), tint: rgb('#eeddd8') },
}

function rgb(hex: string): Vec3 {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as Vec3
}

export interface FluidLayout {
  /** The room kept for the shape, in CSS pixels from the top left. */
  stage: DOMRect
  /** The conversation: the liquid fades behind it. */
  text: DOMRect
}

export interface Fluid {
  setState: (state: FluidState) => void
  splash: (force: number) => void
  /** For judging speed on a device: frames a second and the size of the picture. */
  stats: () => string
  dispose: () => void
}

/** Strip under the shape that the state line takes. */
const STATE_LINE = 44

/** Returns null when the browser cannot draw it. */
export function createFluid(canvas: HTMLCanvasElement, layout: () => FluidLayout | null): Fluid | null {
  const context = canvas.getContext('webgl2', { antialias: false, alpha: false })
  if (!context) return null
  const gl: WebGL2RenderingContext = context

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const pieces = new Pieces(calm)
  const mobile = matchMedia(MOBILE_QUERY)
  const swarm = new Swarm(mobile.matches, calm)
  const a = new Float32Array(PIECES * 4)
  const b = new Float32Array(PIECES * 3)
  const c = new Float32Array(PIECES * 3)
  const drops = new Float32Array((MAX_DROPS + 1) * 4)

  let program: WebGLProgram
  let paper: WebGLProgram
  try {
    program = link(gl, VERT, FLUID)
    paper = link(gl, VERT, PAPER)
  } catch (err) {
    console.error(err)
    return null
  }
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const u = {
    res: uniform('u_res'), center: uniform('u_center'), unit: uniform('u_unit'), time: uniform('u_time'),
    energy: uniform('u_energy'), ink: uniform('u_ink'), goo: uniform('u_goo'), stick: uniform('u_stick'),
    a: uniform('u_a'), b: uniform('u_b'), c: uniform('u_c'), drop: uniform('u_drop'), tint: uniform('u_tint'), text: uniform('u_text'),
    tiles: uniform('u_tiles'), tile: uniform('u_tile'), paper: uniform('u_paper'),
  }

  const paperRes = gl.getUniformLocation(paper, 'u_res')
  const sheet = gl.createTexture()
  const frameBuffer = gl.createFramebuffer()
  let drawnWidth = 0
  let drawnHeight = 0
  /** Draws the paper for this size of canvas into its texture, on unit 1. */
  function drawPaper(w: number, h: number): void {
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, sheet)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet, 0)
    gl.useProgram(paper)
    gl.uniform2f(paperRes, w, h)
    gl.viewport(0, 0, w, h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.activeTexture(gl.TEXTURE0)
    drawnWidth = w
    drawnHeight = h
  }

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  let tiles = new Uint32Array(0)
  let cols = 0
  let rows = 0

  let state: FluidState = 'IDLE'
  let ink = [...LOOK.IDLE.ink] as Vec3
  let tint = [...LOOK.IDLE.tint] as Vec3
  let energy = 0
  let hear = 0
  /** The bead that collects in the middle while listening; negative is absent. */
  let core = -0.1
  let held = 0
  let time = 0
  let last = performance.now()
  const pace = createPace()
  let request = 0

  function frame(now: number): void {
    request = requestAnimationFrame(frame)
    // a very fast screen would double the work for nothing anyone would see
    if (now - last < MIN_FRAME_MS) return
    const box = layout()
    if (!box) return
    const raw = (now - last) / 1000
    const dt = Math.min(Math.max(raw, 0), 0.05)
    last = now
    time += dt * (calm ? 0.15 : 1)
    const towards = (value: number, goal: number, rate: number) => value + (goal - value) * (1 - Math.exp(-rate * dt))

    energy = towards(energy, state === 'LISTENING' && !calm ? 0.15 + 0.75 * Math.abs(Math.sin(time * 3.3) * Math.sin(time * 1.4)) : 0, 11)
    hear = towards(hear, state === 'LISTENING' ? 1 : 0, 3.5)
    ink = ink.map((v, i) => towards(v, LOOK[state].ink[i]!, 3.5)) as Vec3
    tint = tint.map((v, i) => towards(v, LOOK[state].tint[i]!, 4)) as Vec3

    pace.frame(raw * 1000)
    // phone screens are dense enough to take a softer picture
    const dpr = Math.min(window.devicePixelRatio, mobile.matches ? 1.25 : 1.75) * pace.scale
    const W = window.innerWidth, H = window.innerHeight
    const w = Math.round(W * dpr), h = Math.round(H * dpr)
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    if (drawnWidth !== w || drawnHeight !== h) drawPaper(w, h)

    const room = box.stage.height - STATE_LINE
    const unit = Math.max(30, Math.min(box.stage.width / 2.8, room / 2.75))
    const stage: Stage = {
      width: W,
      height: H,
      cx: box.stage.left + box.stage.width / 2,
      cy: H - (box.stage.top + room / 2) + Math.sin(time * 0.7) * unit * 0.04,
      unit,
    }

    // small steps keep the springs steady when a frame is late
    for (let n = 0; n < 3; n++) pieces.flow(dt / 3, time)
    pieces.list.forEach((piece, i) => {
      const [p, q, mid] = piece.p
      const bend = mid.map((v, j) => v - (p[j]! + q[j]!) / 2) as Vec3
      // a piece in flight may not bow further than its length allows
      const size = Math.hypot(...bend), most = 0.2 * distance(p, q) + 0.01, k = size > most ? most / size : 1
      // listening draws the pyramid in and fattens it
      const ear = piece.to.name === 'tetra' ? energy * hear : 0
      const grow = 1 - ear * 0.035
      const fat = 1 + ear * 0.18 + 0.025 * Math.sin(time * 1.6)
      a.set([p[0] * grow, p[1] * grow, p[2] * grow, piece.r * fat], i * 4)
      b.set(q.map((v) => v * grow), i * 3)
      c.set(bend.map((v) => v * k * grow), i * 3)
    })

    swarm.drive(dt, time, state, stage)
    swarm.write(drops, stage)
    held = state === 'LISTENING' ? held + dt : 0
    core = towards(core, state === 'LISTENING' ? 0.14 + Math.min(held, 4) * 0.035 + energy * 0.07 : -0.1, 6)
    drops.set([0, 0, 0, core], MAX_DROPS * 4)

    const goo = 0.0008 + pieces.goo * 0.16
    const tile = Math.max(1, Math.round(TILE * dpr))
    if (cols !== Math.ceil(w / tile) || rows !== Math.ceil(h / tile)) {
      cols = Math.ceil(w / tile)
      rows = Math.ceil(h / tile)
      tiles = new Uint32Array(cols * rows * 4)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, cols, rows, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, null)
    }
    fillTiles(tiles, cols, rows,
      { cx: stage.cx * dpr, cy: stage.cy * dpr, unit: unit * dpr, tile, blend: 13 / unit, goo },
      drops, a, b, c)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGBA_INTEGER, gl.UNSIGNED_INT, tiles)

    gl.useProgram(program)
    gl.uniform1i(u.tiles, 0)
    gl.uniform1i(u.paper, 1)
    gl.uniform1f(u.tile, tile)
    gl.viewport(0, 0, w, h)
    gl.uniform2f(u.res, w, h)
    gl.uniform2f(u.center, stage.cx * dpr, stage.cy * dpr)
    gl.uniform1f(u.unit, unit * dpr)
    gl.uniform1f(u.time, time)
    gl.uniform1f(u.energy, energy)
    gl.uniform3fv(u.ink, ink)
    gl.uniform3fv(u.tint, tint)
    gl.uniform1f(u.goo, goo)
    gl.uniform1f(u.stick, 13 * dpr)
    gl.uniform4fv(u.a, a)
    gl.uniform3fv(u.b, b)
    gl.uniform3fv(u.c, c)
    gl.uniform4fv(u.drop, drops)
    gl.uniform4f(u.text, box.text.left * dpr, h - box.text.bottom * dpr, box.text.right * dpr, h - box.text.top * dpr)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  request = requestAnimationFrame(frame)

  return {
    setState(next) {
      if (next === state) return
      state = next
      pieces.reform(LOOK[next].shape)
    },
    splash: (force) => swarm.splash(force),
    stats: () => `${pace.fps} fps · ${canvas.width}×${canvas.height} · scale ${pace.scale.toFixed(2)}`,
    dispose() {
      cancelAnimationFrame(request)
      gl.deleteProgram(program)
      gl.deleteProgram(paper)
    },
  }
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram()
  if (!program) throw new Error('could not create a WebGL program')
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('could not create a shader')
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader failed')
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link failed')
  return program
}
