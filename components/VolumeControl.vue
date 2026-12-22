<script setup lang="ts">
import { Volume1, Volume2, VolumeX } from 'lucide-vue-next'

const props = defineProps<{
  volume: number
}>()

const emit = defineEmits<{
  (e: 'update:volume', v: number): void
}>()

const isOpen = ref(false)
const rootEl = ref<HTMLElement | null>(null)
const volumeBeforeMute = ref(0.8)
const percent = computed(() => Math.round(props.volume * 100))
const icon = computed(() => (props.volume <= 0 ? VolumeX : props.volume < 0.5 ? Volume1 : Volume2))

function onInput(e: Event): void {
  const raw = (e.target as HTMLInputElement).valueAsNumber
  if (Number.isFinite(raw)) emit('update:volume', raw / 100)
}

function toggleMute(): void {
  if (props.volume > 0) {
    volumeBeforeMute.value = props.volume
    emit('update:volume', 0)
  } else {
    emit('update:volume', volumeBeforeMute.value || 0.8)
  }
}

function onPointerDown(e: PointerEvent): void {
  if (!rootEl.value?.contains(e.target as Node)) isOpen.value = false
}
function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && isOpen.value) {
    e.stopPropagation()
    isOpen.value = false
  }
}
onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown)
  document.addEventListener('keydown', onKeyDown, true)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', onPointerDown)
  document.removeEventListener('keydown', onKeyDown, true)
})
</script>

<template>
  <div ref="rootEl" class="vol">
    <button type="button" aria-label="Volume" :aria-expanded="isOpen" @click="isOpen = !isOpen">
      <component :is="icon" class="lucide" aria-hidden="true" />
    </button>
    <div v-if="isOpen" class="pop">
      <button type="button" :aria-label="volume === 0 ? 'Unmute' : 'Mute'" :aria-pressed="volume === 0" @click="toggleMute">
        <component :is="icon" class="lucide" aria-hidden="true" />
      </button>
      <input type="range" min="0" max="100" :value="percent" aria-label="Volume" :style="{ '--fill': `${percent}%` }" @input="onInput">
      <output>{{ percent }}%</output>
    </div>
  </div>
</template>
