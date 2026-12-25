/* Draws the liquid behind the page and keeps it moving. */
import {
  FloatType, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, OrthographicCamera,
  PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, WebGLRenderer,
  type IUniform,
} from 'three'
import { release, takeStruck } from './keys'
import { COUNT, Liquid, type Tube } from './liquid'
import { Pieces } from './pieces'
import { COMPOSE, DROP_FRAG, DROP_VERT, MELT, PASS_VERT, SHRINK, SOFTEN } from './shader'
import { DROPS, FULL, Swarm } from './swarm'
import { PIECES, type ShapeName, type Vec3 } from './shapes'
import type { FluidState } from './state'
import { MOBILE_QUERY } from '../consts'

/** Each state has a shape and an ink. */
type Look = { shape: ShapeName; colour: Vec3 }

/** The faces of being ready: the next one is taken each time butler comes back to it. */
export const READY: Look[] = [
  { shape: 'bob', colour: [0.86, 0.62, 0.36] },
  { shape: 'knot', colour: [1, 0.45, 0.32] },
  { shape: 'bowtie', colour: [0.93, 0.27, 0.34] },
  { shape: 'cup', colour: [0.36, 0.66, 0.98] },
  { shape: 'bell', colour: [1, 0.6, 0.14] },
  { shape: 'infinity', colour: [0.55, 0.78, 0.26] },
  { shape: 'hat', colour: [0.58, 0.47, 0.95] },
  { shape: 'wave', colour: [0.3, 0.48, 0.95] },
  { shape: 'atom', colour: [0.8, 0.46, 0.88] },
]

/** The shape and the one colour of each busy state. */
const BUSY: Record<Exclude<FluidState, 'IDLE'>, Look> = {
  LISTENING: { shape: 'tetra', colour: [0.15, 0.74, 0.66] },
  THINKING: { shape: 'cube', colour: [1, 0.72, 0.18] },
  SPEAKING: { shape: 'gyro', colour: [0.95, 0.43, 0.66] },
}

export interface FluidLayout {
  /** The room kept for the shape, in CSS pixels from the top left. */
  stage: DOMRect
}

export interface Fluid {
  setState: (state: FluidState) => void
  /** Takes this shape in place of the state's own; null gives it back. */
  form: (shape: ShapeName | null) => void
  splash: (force: number) => void
  /** Frames delivered over the last two seconds and the longest wait among them. */
  stats: () => string
  dispose: () => void
  /** Where the cursor or finger is on the page, or null once it has gone: droplets flee it. */
  scare: (at: [number, number] | null) => void
}

/** How far apart the surface is read for lighting, and how far it is smoothed, in CSS pixels. */
const SLOPE = 4
const REACH = 1.8

/** Returns null when the browser cannot draw it. */
export function createFluid(canvas: HTMLCanvasElement, layout: () => FluidLayout | null, onCount: (n: number) => void = () => {}): Fluid | null {
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false })
  } catch (err) {
    console.error(err)
    return null
  }
  const has = (name: string) => renderer.extensions.has(name)
  if (!has('EXT_color_buffer_float') && !has('EXT_color_buffer_half_float')) {
    renderer.dispose()
    return null
  }
  renderer.setPixelRatio(1)

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const mobile = matchMedia(MOBILE_QUERY)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  camera.position.z = 5

  const liquid = new Liquid()
  const pieces = new Pieces(calm)
  pieces.reform(READY[0]!.shape)

  const quad = new PlaneGeometry(2, 2)
  const geometry = new InstancedBufferGeometry()
  geometry.index = quad.index
  geometry.setAttribute('position', quad.getAttribute('position'))
  const balls = new InstancedBufferAttribute(liquid.balls, 4)
  const axes = new InstancedBufferAttribute(liquid.axes, 3)
  geometry.setAttribute('ball', balls)
  geometry.setAttribute('axis', axes)
  geometry.instanceCount = COUNT
  const dropMaterial = new ShaderMaterial({ vertexShader: DROP_VERT, fragmentShader: DROP_FRAG })
  const drops = new Mesh(geometry, dropMaterial)
  drops.frustumCulled = false
  const world = new Scene()
  world.add(drops)

  // the loose droplets, drawn into the same skin so they merge with the shape
  const swarm = new Swarm(Math.random, calm)
  const loose = new InstancedBufferGeometry()
  loose.index = quad.index
  loose.setAttribute('position', quad.getAttribute('position'))
  const looseBalls = new InstancedBufferAttribute(swarm.balls, 4)
  const looseAxes = new InstancedBufferAttribute(swarm.axes, 3)
  loose.setAttribute('ball', looseBalls)
  loose.setAttribute('axis', looseAxes)
  loose.instanceCount = DROPS
  const strays = new Mesh(loose, dropMaterial)
  strays.frustumCulled = false
  world.add(strays)

  const full = new PlaneGeometry(2, 2)
  const materials: ShaderMaterial[] = [dropMaterial]
  function pass<U extends Record<string, IUniform>>(fragmentShader: string, uniforms: U) {
    const material = new ShaderMaterial({ uniforms, vertexShader: PASS_VERT, fragmentShader, depthTest: false })
    materials.push(material)
    const scene = new Scene()
    scene.add(new Mesh(full, material))
    return { scene, u: uniforms }
  }
  const run = (p: { scene: Scene }, target: WebGLRenderTarget | null) => {
    renderer.setRenderTarget(target)
    renderer.render(p.scene, camera)
  }
  const melt = pass(MELT, { map: { value: null as unknown }, step_: { value: new Vector2() } })
  const shrink = pass(SHRINK, { map: { value: null as unknown }, texel: { value: new Vector2() } })
  const soften = pass(SOFTEN, { map: { value: null as unknown }, step_: { value: new Vector2() } })
  const compose = pass(COMPOSE, {
    map: { value: null as unknown }, shade_: { value: null as unknown }, texel: { value: new Vector2() }, res: { value: new Vector2() },
    centre: { value: new Vector2() }, perTexel: { value: 1 }, unit: { value: 1 }, slope: { value: SLOPE },
    flat_: { value: new Vector3(...READY[0]!.colour) },
  })

  const fine = has('EXT_color_buffer_float') && has('OES_texture_float_linear')
  const options = { type: fine ? FloatType : HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter }
  const near = new WebGLRenderTarget(2, 2, options)
  const spare = new WebGLRenderTarget(2, 2, { ...options, depthBuffer: false })
  const shadow = new WebGLRenderTarget(2, 2, { depthBuffer: false })
  const shadowSpare = new WebGLRenderTarget(2, 2, { depthBuffer: false })

  let state: FluidState = 'IDLE'
  let ready = 0
  const look = () => state === 'IDLE' ? READY[ready % READY.length]! : BUSY[state]
  let asked: ShapeName | null = null
  let feared: [number, number] | null = null
  /** How swollen the shape is with what it has swallowed: 0 to 1, on a spring so it wobbles. */
  let swell = 0
  let swelling = 0
  let counted = 0
  let energy = 0
  let time = 0
  let last = performance.now()
  let request = 0
  let sized = ''
  const gaps: number[] = []
  const tubes: Tube[] = Array.from({ length: PIECES }, () => ({ p: [0, 0, 0], q: [0, 0, 0], mid: [0, 0, 0], r: 0.15 }))
  const view = { width: 1, height: 1, cx: 0, cy: 0, unit: 1 }

  // droplets leave from, and return to, a particle of the shape
  const surface = (n: number): [number, number, number] => {
    const at = (n % COUNT) * 4
    return [liquid.balls[at]!, liquid.balls[at + 1]!, liquid.balls[at + 2]!]
  }

  function frame(now: number): void {
    request = requestAnimationFrame(frame)
    // a 120 Hz screen draws every other refresh; 90 Hz draws every one
    if (now - last < 10) return
    const box = layout()
    if (!box) return
    const gap = now - last
    last = now
    if (gap < 1000) gaps.push(gap)
    if (gaps.length > 240) gaps.shift()
    const dt = Math.min(Math.max(gap / 1000, 0), 1 / 30)
    time += dt * (calm ? 0.15 : 1)
    const towards = (value: number, goal: number, rate: number) => value + (goal - value) * (1 - Math.exp(-rate * dt))

    const W = window.innerWidth, H = window.innerHeight
    const room = box.stage.height
    const unit = Math.max(30, Math.min(box.stage.width / 2.3, room / 2.25))
    view.width = W
    view.height = H
    view.unit = unit
    view.cx = box.stage.left + box.stage.width / 2
    view.cy = H - (box.stage.top + room / 2) + Math.sin(time * 0.7) * unit * 0.04

    // phones draw the surface on a coarser grid
    const screen = Math.min(window.devicePixelRatio, mobile.matches ? 1.5 : 2)
    const grid = Math.min(window.devicePixelRatio, mobile.matches ? 1 : 1.5)
    const size = `${W}x${H}x${screen}x${grid}`
    if (size !== sized) {
      sized = size
      renderer.setSize(Math.round(W * screen), Math.round(H * screen), false)
      near.setSize(Math.round(W * grid), Math.round(H * grid))
      spare.setSize(near.width, near.height)
      shadow.setSize(Math.round(W / 8), Math.round(H / 8))
      shadowSpare.setSize(shadow.width, shadow.height)
      shrink.u.texel.value.set(4 / near.width, 4 / near.height)
      compose.u.texel.value.set(1 / near.width, 1 / near.height)
      compose.u.res.value.set(W, H)
      compose.u.slope.value = SLOPE * grid
    }

    camera.left = -view.cx / unit
    camera.right = (W - view.cx) / unit
    camera.bottom = -view.cy / unit
    camera.top = (H - view.cy) / unit
    camera.updateProjectionMatrix()

    release(dt)
    // a key struck sends a ripple out from it
    for (const key of takeStruck()) {
      if (pieces.shape !== 'slab') continue
      if (key === 8) liquid.poke(0, -0.41, 0, -1.5)
      else liquid.poke((key % 4 - 1.5) * 0.46, key < 4 ? 0.3 : -0.06, 0, -3)
    }
    // small steps keep the springs steady when a frame is late
    for (let n = 0; n < 3; n++) pieces.flow(dt / 3, time)
    // a full shape shivers before it goes
    swelling = (swelling + ((asked ? 0 : swarm.count / FULL) - swell) * 90 * dt) * Math.exp(-7 * dt)
    swell += swelling * dt
    // as big as the page has room for when full
    const most = Math.max(1.3, Math.min(1.8, Math.min(W, H) / 2 / unit / 1.05))
    const size_ = 1 + swell * (most - 1) + (swarm.count > FULL - 6 && !asked ? Math.sin(time * 38) * 0.012 : 0)
    pieces.list.forEach((piece, i) => {
      const tube = tubes[i]!
      const grown = (v: [number, number, number]): [number, number, number] => [v[0] * size_, v[1] * size_, v[2] * size_]
      tube.p = grown(piece.p[0])
      tube.q = grown(piece.p[1])
      tube.mid = grown(piece.p[2])
      tube.r = piece.r * (1 + swell * 0.9)
    })
    energy = towards(energy, calm ? 0
      : state === 'LISTENING' ? Math.abs(Math.sin(time * 3.3) * Math.sin(time * 1.4))
        : state === 'SPEAKING' ? Math.abs(Math.sin(time * 5.1) * Math.sin(time * 2.2)) * 0.7
          : 0, 11)
    // the droplets of the last frame shape the liquid of this one
    for (const hit of swarm.hits) liquid.poke(...hit)
    liquid.step(dt, tubes, 1 + energy * 0.13, swarm.balls)
    balls.needsUpdate = true
    axes.needsUpdate = true
    swarm.threat = feared && [(feared[0] - view.cx) / unit, (H - feared[1] - view.cy) / unit]
    swarm.step(dt, time, state, {
      left: view.cx / unit, right: (W - view.cx) / unit,
      bottom: view.cy / unit, top: (H - view.cy) / unit,
    }, surface, asked !== null, size_)
    if (swarm.burst) liquid.splash(3.2)
    if (swarm.count !== counted) onCount(counted = swarm.count)
    looseBalls.needsUpdate = true
    looseAxes.needsUpdate = true

    renderer.setClearColor(0x000000, 0)
    renderer.setRenderTarget(near)
    renderer.clear()
    renderer.render(world, camera)
    const reach = REACH * grid
    melt.u.map.value = near.texture
    melt.u.step_.value.set(reach / near.width, 0)
    run(melt, spare)
    melt.u.map.value = spare.texture
    melt.u.step_.value.set(0, reach / near.height)
    run(melt, near)

    shrink.u.map.value = near.texture
    run(shrink, shadow)
    soften.u.map.value = shadow.texture
    soften.u.step_.value.set(1.4 / shadow.width, 0)
    run(soften, shadowSpare)
    soften.u.map.value = shadowSpare.texture
    soften.u.step_.value.set(0, 1.4 / shadow.height)
    run(soften, shadow)

    const goal = look().colour, colour = compose.u.flat_.value
    colour.set(towards(colour.x, goal[0], 4), towards(colour.y, goal[1], 4), towards(colour.z, goal[2], 4))
    compose.u.map.value = near.texture
    compose.u.shade_.value = shadow.texture
    compose.u.centre.value.set(view.cx / W, view.cy / H)
    compose.u.unit.value = unit
    compose.u.perTexel.value = (W / unit) / near.width
    run(compose, null)
  }
  request = requestAnimationFrame(frame)

  return {
    setState(next) {
      if (next === state) return
      // leaving: the next face is waiting when it comes back
      if (state === 'IDLE') ready++
      state = next
      pieces.reform(asked ?? look().shape)
    },
    form(shape) {
      asked = shape
      pieces.reform(asked ?? look().shape)
    },
    splash: (force) => liquid.splash(force),
    scare: (at) => { feared = at },
    stats() {
      let span = 0, n = 0
      for (let i = gaps.length - 1; i >= 0 && span < 2000; i--, n++) span += gaps[i]!
      return n ? `${Math.round(1000 * n / span)} fps · worst ${Math.round(Math.max(...gaps.slice(-n)))} ms` : '…'
    },
    dispose() {
      cancelAnimationFrame(request)
      for (const target of [near, spare, shadow, shadowSpare]) target.dispose()
      for (const material of materials) material.dispose()
      for (const shape of [geometry, loose, quad, full]) shape.dispose()
      renderer.dispose()
    },
  }
}
