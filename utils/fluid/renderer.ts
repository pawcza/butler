/* Draws the liquid behind the page and keeps it moving. */
import {
  FloatType, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, OrthographicCamera,
  PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget, WebGLRenderer,
  type IUniform,
} from 'three'
import { COUNT, Liquid, type Tube } from './liquid'
import { Pieces } from './pieces'
import { COMPOSE, DROP_FRAG, DROP_VERT, MELT, PASS_VERT, SHRINK, SOFTEN } from './shader'
import { PIECES, type ShapeName, type Vec3 } from './shapes'
import type { FluidState } from './state'
import { MOBILE_QUERY } from '../consts'

/** Each state has a shape and an ink. */
export const LOOK: Record<FluidState, { shape: ShapeName; ink: Vec3; tint: Vec3 }> = {
  IDLE: { shape: 'knot', ink: [0.016, 0.016, 0.02], tint: [1, 1, 1] },
  LISTENING: { shape: 'tetra', ink: [0.02, 0.05, 0.12], tint: [0.8, 0.95, 1.35] },
  THINKING: { shape: 'cube', ink: [0.09, 0.055, 0.022], tint: [1.3, 1.1, 0.75] },
  SPEAKING: { shape: 'gyro', ink: [0.1, 0.022, 0.026], tint: [1.35, 0.85, 0.8] },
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
  /** Cuts from one point of the window to another, in CSS pixels. */
  cut: (ax: number, ay: number, bx: number, by: number) => void
  /** Frames delivered over the last two seconds and the longest wait among them. */
  stats: () => string
  dispose: () => void
}

/** Strip under the shape that the state line takes. */
const STATE_LINE = 44
/** How far apart the surface is read for lighting, and how far it is smoothed, in CSS pixels. */
const SLOPE = 4
const REACH = 1.8

/** Returns null when the browser cannot draw it. */
export function createFluid(canvas: HTMLCanvasElement, layout: () => FluidLayout | null): Fluid | null {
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
  pieces.reform(LOOK.IDLE.shape)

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
    ink: { value: new Vector3(...LOOK.IDLE.ink) }, tint: { value: new Vector3(...LOOK.IDLE.tint) }, text: { value: new Vector4() },
  })

  const fine = has('EXT_color_buffer_float') && has('OES_texture_float_linear')
  const options = { type: fine ? FloatType : HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter }
  const near = new WebGLRenderTarget(2, 2, options)
  const spare = new WebGLRenderTarget(2, 2, { ...options, depthBuffer: false })
  const shadow = new WebGLRenderTarget(2, 2, { depthBuffer: false })
  const shadowSpare = new WebGLRenderTarget(2, 2, { depthBuffer: false })

  let state: FluidState = 'IDLE'
  let energy = 0
  let time = 0
  let last = performance.now()
  let request = 0
  let sized = ''
  const gaps: number[] = []
  const tubes: Tube[] = Array.from({ length: PIECES }, () => ({ p: [0, 0, 0], q: [0, 0, 0], mid: [0, 0, 0], r: 0.15 }))
  const view = { width: 1, height: 1, cx: 0, cy: 0, unit: 1 }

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
    const room = box.stage.height - STATE_LINE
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

    // small steps keep the springs steady when a frame is late
    for (let n = 0; n < 3; n++) pieces.flow(dt / 3, time)
    pieces.list.forEach((piece, i) => {
      const tube = tubes[i]!
      tube.p = piece.p[0]
      tube.q = piece.p[1]
      tube.mid = piece.p[2]
      tube.r = piece.r
    })
    energy = towards(energy, calm ? 0
      : state === 'LISTENING' ? Math.abs(Math.sin(time * 3.3) * Math.sin(time * 1.4))
        : state === 'SPEAKING' ? Math.abs(Math.sin(time * 5.1) * Math.sin(time * 2.2)) * 0.7
          : 0, 11)
    liquid.step(dt, tubes, 1 + energy * 0.13)
    balls.needsUpdate = true
    axes.needsUpdate = true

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

    const look = LOOK[state]
    const ink = compose.u.ink.value, tint = compose.u.tint.value
    ink.set(towards(ink.x, look.ink[0], 3.5), towards(ink.y, look.ink[1], 3.5), towards(ink.z, look.ink[2], 3.5))
    tint.set(towards(tint.x, look.tint[0], 4), towards(tint.y, look.tint[1], 4), towards(tint.z, look.tint[2], 4))
    compose.u.map.value = near.texture
    compose.u.shade_.value = shadow.texture
    compose.u.centre.value.set(view.cx / W, view.cy / H)
    compose.u.unit.value = unit
    compose.u.perTexel.value = (W / unit) / near.width
    compose.u.text.value.set(box.text.left, H - box.text.bottom, box.text.right, H - box.text.top)
    run(compose, null)
  }
  request = requestAnimationFrame(frame)

  const toShape = (x: number, y: number): [number, number] => [(x - view.cx) / view.unit, (view.height - y - view.cy) / view.unit]

  return {
    setState(next) {
      if (next === state) return
      state = next
      pieces.reform(LOOK[next].shape)
    },
    splash: (force) => liquid.splash(force),
    cut: (ax, ay, bx, by) => liquid.cut(...toShape(ax, ay), ...toShape(bx, by)),
    stats() {
      let span = 0, n = 0
      for (let i = gaps.length - 1; i >= 0 && span < 2000; i--, n++) span += gaps[i]!
      return n ? `${Math.round(1000 * n / span)} fps · worst ${Math.round(Math.max(...gaps.slice(-n)))} ms` : '…'
    },
    dispose() {
      cancelAnimationFrame(request)
      for (const target of [near, spare, shadow, shadowSpare]) target.dispose()
      for (const material of materials) material.dispose()
      for (const shape of [geometry, quad, full]) shape.dispose()
      renderer.dispose()
    },
  }
}
