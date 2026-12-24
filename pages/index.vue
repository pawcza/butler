<script setup lang="ts">
import { LoaderCircle, Maximize, Minimize, Pause, Play, Square } from 'lucide-vue-next'
import type { FluidState } from '~/utils/fluid/swarm'

const {
  state,
  isConnected,
  error,
  chatLog,
  conversationId,
  newConversation,
  openConversation,
  forgetConversation,
  sendCommand,
  startTalking,
  stopTalking,
  isProcessingWake,
  isWakeListening,
  isCapturing,
  audioEnergy,
  isSpeaking,
  isPlaying,
  isStreaming,
  isPaused,
  speechProgress,
  stopSpeaking,
  pauseSpeaking,
  resumeSpeaking,
  volume,
  setVolume,
} = useVoice()

const isRecording = ref(false)
const isFullscreen = ref(false)

function toggleFullscreen(): void {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {})
    isFullscreen.value = true
  } else {
    document.exitFullscreen().catch(() => {})
    isFullscreen.value = false
  }
}

onMounted(() => {
  document.addEventListener('fullscreenchange', () => {
    isFullscreen.value = !!document.fullscreenElement
  })
})

const canInteract = computed(() => isConnected.value && state.value === 'IDLE')

// Minimum hold time (ms) to avoid sending near-empty audio on accidental clicks
const MIN_HOLD_MS = 300
let pressStartedAt = 0

// Virtual display state — resolves the client's own capture into display states.
// Server LISTENING = transcribing audio (processing phase) → show as THINKING.
// A capture that is really streaming to the server (button, space, or the window a bare wake word
// opens) → show as LISTENING, whatever the server still says: a press over speech or over a reply
// being written starts it before the server's state follows. A press that opened no capture shows nothing.
const activeState = computed<FluidState>(() => {
  if (isWakeListening.value || isCapturing.value) return 'LISTENING'
  if (isProcessingWake.value) return 'THINKING'
  if (state.value === 'LISTENING') return 'THINKING'
  if (state.value === 'EXECUTING') return 'THINKING'
  return state.value
})

function beginSpeaking(): void {
  if (!isConnected.value) return
  if (isSpeaking.value) {
    // Barge-in: talking over butler silences it. If the model is still writing, the capture that
    // follows also interrupts the turn, on the server.
    stopSpeaking()
  } else if (!isStreaming.value && !canInteract.value) {
    return
  }
  pressStartedAt = Date.now()
  isRecording.value = true
  void startTalking()
}

function onPressStart(e: Event): void {
  // Avatar + spacebar path: preventDefault so space doesn't page-scroll and touch doesn't
  // trigger native gestures on the canvas. Chat log calls beginSpeaking directly so native
  // scroll can proceed.
  e.preventDefault()
  beginSpeaking()
}

function onPressEnd(): void {
  if (!isRecording.value) return
  isRecording.value = false
  if (Date.now() - pressStartedAt < MIN_HOLD_MS) {
    // Too short — discard without sending
    stopTalking(true)
    return
  }
  stopTalking()
}

function handleKeyDown(e: KeyboardEvent): void {
  if (e.target instanceof Element && e.target.closest('dialog, header')) return
  if (e.code === 'Escape' && isSpeaking.value) {
    stopSpeaking()
    return
  }
  if (
    document.activeElement?.tagName === 'INPUT' ||
    document.activeElement?.tagName === 'TEXTAREA'
  ) return
  if (e.code === 'Space' && !e.repeat) onPressStart(e)
}

function handleKeyUp(e: KeyboardEvent): void {
  if (e.code === 'Space') onPressEnd()
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('keyup', handleKeyUp)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('keyup', handleKeyUp)
})

const LABELS: Record<FluidState, [string, string]> = {
  IDLE: ['Ready', 'Hold the button or space'],
  LISTENING: ['Listening', 'Release to send'],
  THINKING: ['Thinking', 'Working on it'],
  SPEAKING: ['Speaking', 'Press to interrupt'],
}
/** The colour of the state line and the button, to match the ink the liquid takes. */
const COLOURS: Record<FluidState, string> = { IDLE: '#121113', LISTENING: '#1b2f52', THINKING: '#4f381c', SPEAKING: '#5c1f22' }
const label = computed<[string, string]>(() => {
  if (!isConnected.value) return ['Offline', 'Reconnecting']
  if (activeState.value === 'SPEAKING' && isPaused.value) return ['Paused', 'Press to interrupt']
  return LABELS[activeState.value]
})

/** What the main button does when nothing is typed. */
const buttonMode = computed(() => {
  if (activeState.value === 'LISTENING') return 'listening'
  if (isSpeaking.value || isStreaming.value) return 'stop'
  return canInteract.value ? 'talk' : 'wait'
})

const stageEl = ref<HTMLElement | null>(null)
const logEl = ref<{ $el: HTMLElement } | null>(null)
const textEl = computed(() => logEl.value?.$el ?? null)
const unsupported = ref(false)
</script>

<template>
  <ClientOnly>
    <FluidScene :state="activeState" :stage="stageEl" :text="textEl" @unsupported="unsupported = true" />
  </ClientOnly>

  <div class="app" :class="{ offline: !isConnected }" :style="{ '--state': COLOURS[activeState] }">
    <header>
      <div class="brand">Butler</div>
      <div class="actions">
        <ConversationList
          :active-id="conversationId"
          :disabled="!canInteract"
          @open="openConversation"
          @new="newConversation"
          @deleted="forgetConversation"
        />
        <ClientOnly>
          <VolumeControl :volume="volume" @update:volume="setVolume" />
        </ClientOnly>
        <button type="button" :aria-label="isFullscreen ? 'Leave full screen' : 'Full screen'" @click="toggleFullscreen">
          <component :is="isFullscreen ? Minimize : Maximize" class="lucide" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div
      ref="stageEl" class="stage"
      @pointerdown="onPressStart" @pointerup="onPressEnd" @pointercancel="onPressEnd" @pointerleave="onPressEnd"
      @contextmenu.prevent
    >
      <div class="state" aria-live="polite">
        <LoaderCircle v-if="!isConnected" class="lucide spin" aria-hidden="true" />
        <span><b>{{ label[0] }}</b> {{ unsupported ? 'This browser cannot draw the fluid' : label[1] }}</span>
        <span v-if="isSpeaking" class="speech" @pointerdown.stop @pointerup.stop>
          <button v-if="isPlaying" type="button" :aria-label="isPaused ? 'Resume speech' : 'Pause speech'" @click="isPaused ? resumeSpeaking() : pauseSpeaking()">
            <component :is="isPaused ? Play : Pause" class="lucide" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Stop speaking (Escape)" @click="stopSpeaking()">
            <Square class="lucide" fill="currentColor" aria-hidden="true" />
          </button>
        </span>
      </div>
    </div>

    <div v-if="error" role="alert" class="alert">{{ error }}</div>

    <!-- ClientOnly: built from the URL and the WebSocket, so SSR would mismatch. -->
    <ClientOnly>
      <ChatLog
        ref="logEl"
        :log="chatLog"
        :speech="speechProgress"
        :can-send="canInteract"
        :mode="buttonMode"
        @press-start="beginSpeaking"
        @press-end="onPressEnd"
        @stop="stopSpeaking()"
        @send="sendCommand"
      />
    </ClientOnly>
  </div>
</template>
