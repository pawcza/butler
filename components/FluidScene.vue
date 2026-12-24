<script setup lang="ts">
import { createFluid, type Fluid } from '~/utils/fluid/renderer'
import type { FluidState } from '~/utils/fluid/state'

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

defineExpose({ cut: (ax: number, ay: number, bx: number, by: number) => fluid?.cut(ax, ay, bx, by) })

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
  <output v-if="stats" class="fps">{{ stats }}</output>
</template>
