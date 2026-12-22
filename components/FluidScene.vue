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

onMounted(() => {
  if (!canvas.value) return
  fluid = createFluid(canvas.value, () =>
    props.stage && props.text
      ? { stage: props.stage.getBoundingClientRect(), text: props.text.getBoundingClientRect() }
      : null)
  if (!fluid) emit('unsupported')
  else fluid.setState(props.state)
})

watch(() => props.state, (state) => {
  fluid?.splash(state === 'LISTENING' ? 1.1 : 0.6)
  fluid?.setState(state)
})

onUnmounted(() => fluid?.dispose())
</script>

<template>
  <canvas ref="canvas" aria-hidden="true" />
</template>
