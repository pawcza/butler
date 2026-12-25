<script setup lang="ts">
import { createFluid, type Fluid } from '~/utils/fluid/renderer'
import { FULL } from '~/utils/fluid/swarm'
import { live, type ShapeName } from '~/utils/fluid/shapes'
import type { FluidState } from '~/utils/fluid/state'

const props = defineProps<{
  state: FluidState
  /** A shape to take instead of the state's own. */
  shape: ShapeName | null
  /** Loudness, which the volume's columns follow. */
  level: number
  /** The room kept for the shape. */
  stage: HTMLElement | null
}>()

const emit = defineEmits<{ unsupported: [] }>()

const canvas = ref<HTMLCanvasElement | null>(null)
let fluid: Fluid | null = null
/** Shown with `?fps` in the address, to judge speed on a device. */
const stats = ref('')
/** Droplets the shape holds. */
const held = ref(0)
let meter: ReturnType<typeof setInterval> | undefined

/* the canvas takes no pointer of its own, so the whole page is watched */
const scare = (e: PointerEvent) => fluid?.scare([e.clientX, e.clientY])
const calmDown = (e: PointerEvent) => {
  // a lifted finger is gone; a mouse is gone only once it leaves the page
  if (e.type === 'pointerout' ? e.relatedTarget === null : e.pointerType !== 'mouse') fluid?.scare(null)
}
const WATCHED = [['pointermove', scare], ['pointerdown', scare], ['pointerup', calmDown], ['pointercancel', calmDown], ['pointerout', calmDown]] as const

onMounted(() => {
  for (const [type, on] of WATCHED) window.addEventListener(type, on, { passive: true })
  if (!canvas.value) return
  fluid = createFluid(canvas.value, () =>
    props.stage ? { stage: props.stage.getBoundingClientRect() } : null,
  (n) => { held.value = n })
  if (!fluid) emit('unsupported')
  else {
    fluid.setState(props.state)
    fluid.form(props.shape)
  }
  if (new URL(window.location.href).searchParams.has('fps')) meter = setInterval(() => { stats.value = fluid?.stats() ?? 'no WebGL' }, 500)
})

watch(() => props.shape, (shape) => fluid?.form(shape))
watch(() => props.level, (level) => { live.level = level }, { immediate: true })

watch(() => props.state, (state) => {
  fluid?.splash(state === 'LISTENING' ? 1.1 : 0.6)
  fluid?.setState(state)
})

onUnmounted(() => {
  for (const [type, on] of WATCHED) window.removeEventListener(type, on)
  clearInterval(meter)
  fluid?.dispose()
})
</script>

<template>
  <canvas ref="canvas" aria-hidden="true" />
  <MouseCursor />
  <output v-if="held && state === 'IDLE' && !shape" :key="held" class="tally" aria-label="Droplets collected">{{ held }}<small>/{{ FULL }}</small></output>
  <output v-if="stats" class="fps">{{ stats }}</output>
</template>
