<script setup lang="ts">
import { Volume2, VolumeX } from 'lucide-vue-next'

const props = defineProps<{ volume: number }>()
const emit = defineEmits<{ 'update:volume': [value: number] }>()

const percent = computed(() => Math.round(props.volume * 100))
let before = 0.8

function onInput(e: Event): void {
  const raw = (e.target as HTMLInputElement).valueAsNumber
  if (Number.isFinite(raw)) emit('update:volume', raw / 100)
}

function toggleMute(): void {
  if (props.volume > 0) before = props.volume
  emit('update:volume', props.volume > 0 ? 0 : before)
}
</script>

<template>
  <section class="sheet volume" aria-label="Volume">
    <div class="column">
      <output>{{ percent }}</output>
      <input type="range" min="0" max="100" :value="percent" aria-label="Volume" @input="onInput">
      <button type="button" class="pill" :aria-pressed="volume === 0" @click="toggleMute">
        <component :is="volume === 0 ? VolumeX : Volume2" aria-hidden="true" />{{ volume === 0 ? 'Unmute' : 'Mute' }}
      </button>
    </div>
  </section>
</template>
