<script setup lang="ts">
/* The controls at the bottom change with what Butler is doing. The talk button itself never leaves
   while it is held: swapping it would lose the release. */
import { ArrowUp, Keyboard, Mic, Pause, Play, Square, X } from 'lucide-vue-next'
import { keyFor, strike } from '~/utils/fluid/keys'

const props = defineProps<{
  typing: boolean
  pane: boolean
  listening: boolean
  speaking: boolean
  /** A clip is playing, so it can be paused. */
  playing: boolean
  paused: boolean
  /** A reply is being written or waited for. */
  working: boolean
  canSend: boolean
  online: boolean
}>()

const emit = defineEmits<{
  pressStart: []
  pressEnd: []
  send: [text: string]
  type: []
  close: []
  pause: []
  stop: []
}>()

const draft = ref('')
const inputEl = ref<HTMLInputElement | null>(null)
watch(() => props.typing, (typing) => { if (typing) void nextTick(() => inputEl.value?.focus()) })

/* read from what changed rather than from key presses: a phone's keyboard does not name its keys */
function typed(e: Event): void {
  const { inputType, data } = e as InputEvent
  strike(keyFor(inputType?.startsWith('delete') ? null : data ?? draft.value))
}

function submit(): void {
  const text = draft.value.trim()
  if (!text || !props.canSend) return
  emit('send', text)
  draft.value = ''
}

const label = computed(() =>
  props.listening ? 'Release to send' : props.speaking || props.working ? 'Hold to interrupt' : 'Hold to speak')

function onDown(e: PointerEvent): void {
  // keeps the release coming here even when the finger slides off
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  emit('pressStart')
}
</script>

<template>
  <div class="dock">
    <template v-if="typing">
      <form class="type" @submit.prevent="submit">
        <input ref="inputEl" v-model="draft" @input="typed" placeholder="Type to Butler" aria-label="Message" autocomplete="off" enterkeyhint="send">
        <button class="send" aria-label="Send" :disabled="!canSend || !draft.trim()"><ArrowUp aria-hidden="true" /></button>
      </form>
      <button type="button" class="round" aria-label="Close keyboard" @click="emit('close')"><X aria-hidden="true" /></button>
    </template>
    <template v-else>
      <!-- always there, on the same side; what comes and goes sits on the other -->
      <button key="type" type="button" class="round" aria-label="Type instead" @click="emit('type')"><Keyboard aria-hidden="true" /></button>
      <button
        key="talk" type="button" class="talk-button" :class="{ live: listening }" :disabled="!online"
        @pointerdown="onDown" @pointerup="emit('pressEnd')" @pointercancel="emit('pressEnd')" @contextmenu.prevent
      >
        <Mic aria-hidden="true" />{{ label }}
      </button>
      <button v-if="pane" key="close" type="button" class="round" aria-label="Close" @click="emit('close')"><X aria-hidden="true" /></button>
      <template v-else-if="speaking">
        <button v-if="playing" key="pause" type="button" class="round" :aria-label="paused ? 'Resume speech' : 'Pause speech'" @click="emit('pause')">
          <component :is="paused ? Play : Pause" aria-hidden="true" />
        </button>
        <button key="stop" type="button" class="round" aria-label="Stop speaking (Escape)" @click="emit('stop')">
          <Square fill="currentColor" aria-hidden="true" />
        </button>
      </template>
    </template>
  </div>
</template>
