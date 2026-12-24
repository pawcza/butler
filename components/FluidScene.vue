<script setup lang="ts">
import { createFluid, type Fluid } from '~/utils/fluid/renderer'
import type { FluidState } from '~/utils/fluid/swarm'

const props = defineProps<{
  state: FluidState
  /** The room kept for the shape, and the conversation the liquid fades behind. */
  stage: HTMLElement | null
  text: HTMLElement | null
}>()

const emit = defineEmits<{ unsupported: [] }>()

const canvas = ref<HTMLCanvasElement | null>(null)
let fluid: Fluid | null = null
/** Shown with `?fps` in the address, to judge speed on a device. */
const stats = ref('')
let meter: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  if (!canvas.value) return
  fluid = createFluid(canvas.value, () =>
    props.stage && props.text
      ? { stage: props.stage.getBoundingClientRect(), text: props.text.getBoundingClientRect() }
      : null)
  if (!fluid) emit('unsupported')
  else fluid.setState(props.state)
  if (new URL(window.location.href).searchParams.has('fps')) meter = setInterval(() => { stats.value = fluid?.stats() ?? 'no WebGL' }, 500)
})

watch(() => props.state, (state) => {
  fluid?.splash(state === 'LISTENING' ? 1.1 : 0.6)
  fluid?.setState(state)
})

onUnmounted(() => {
  clearInterval(meter)
  fluid?.dispose()
})
</script>

<template>
  <canvas ref="canvas" aria-hidden="true" />
  <output v-if="stats" style="position:fixed;z-index:20;left:8px;bottom:90px;padding:4px 8px;border-radius:8px;background:#000c;color:#fff;font:600 12px ui-monospace,monospace">{{ stats }}</output>
</template>
