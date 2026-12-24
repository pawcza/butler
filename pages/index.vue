<script setup lang="ts">
import { LoaderCircle, Maximize, Minimize, Pause, Play, Square } from 'lucide-vue-next'
import type { FluidState } from '~/utils/fluid/state'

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

/*
 * Two gestures. Holding the shape still talks; dragging cuts, and a drag may start anywhere that is
 * not a control. Talking starts a moment late, so most drags show themselves first (the pre-roll keeps
 * what was said meanwhile), and a drag begun soon after still takes the capture back and cuts.
 */
const HOLD_AFTER_MS = 300
const LATE_DRAG_MS = 1200
const SWIPE_PX = 10
const LATE_SWIPE_PX = 40
/** Where a press belongs to something else. */
const CONTROLS = 'button, header, form, .log, dialog, input, textarea, a'
const scene = ref<{ cut: (ax: number, ay: number, bx: number, by: number) => void } | null>(null)

interface Touching {
  id: number
  x: number
  y: number
  since: number
  onShape: boolean
  cutting: boolean
  holding: ReturnType<typeof setTimeout> | undefined
}
let touch: Touching | null = null

function onDown(e: PointerEvent): void {
  if (touch || e.button !== 0 || !(e.target instanceof Element) || e.target.closest(CONTROLS)) return
  e.preventDefault()
  const onShape = e.target.closest('.stage') !== null
  const next: Touching = { id: e.pointerId, x: e.clientX, y: e.clientY, since: Date.now(), onShape, cutting: false, holding: undefined }
  if (onShape) next.holding = setTimeout(() => { next.holding = undefined; beginSpeaking() }, HOLD_AFTER_MS)
  touch = next
}

function onMove(e: PointerEvent): void {
  if (!touch || touch.id !== e.pointerId) return
  if (!touch.cutting) {
    const moved = Math.hypot(e.clientX - touch.x, e.clientY - touch.y)
    const talking = touch.onShape && !touch.holding
    if (moved < (talking ? LATE_SWIPE_PX : SWIPE_PX)) return
    if (talking) {
      // well into a sentence, a wandering finger is not a cut
      if (Date.now() - touch.since > LATE_DRAG_MS) return
      if (isRecording.value) {
        isRecording.value = false
        stopTalking(true)
      }
    }
    clearTimeout(touch.holding)
    touch.holding = undefined
    touch.cutting = true
  }
  scene.value?.cut(touch.x, touch.y, e.clientX, e.clientY)
  touch.x = e.clientX
  touch.y = e.clientY
}

function onUp(e: PointerEvent): void {
  if (!touch || touch.id !== e.pointerId) return
  const { cutting, holding, onShape } = touch
  touch = null
  if (cutting || !onShape) return
  // a tap still silences speech, as a press does
  if (holding) {
    clearTimeout(holding)
    if (e.type === 'pointerup') beginSpeaking()
  }
  onPressEnd()
}

const POINTER = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp]] as const
onMounted(() => { for (const [type, handler] of POINTER) window.addEventListener(type, handler) })
onUnmounted(() => { for (const [type, handler] of POINTER) window.removeEventListener(type, handler) })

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

/** Said to screen readers only: on screen the shape itself tells the state. */
const LABELS: Record<FluidState, string> = { IDLE: 'Ready', LISTENING: 'Listening', THINKING: 'Thinking', SPEAKING: 'Speaking' }
/** The colour of the button, to match the ink the liquid takes. */
const COLOURS: Record<FluidState, string> = { IDLE: '#121113', LISTENING: '#1b2f52', THINKING: '#4f381c', SPEAKING: '#5c1f22' }
const label = computed(() => {
  if (!isConnected.value) return 'Offline'
  if (activeState.value === 'SPEAKING' && isPaused.value) return 'Paused'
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
    <FluidScene ref="scene" :state="activeState" :stage="stageEl" :text="textEl" @unsupported="unsupported = true" />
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
     
      @contextmenu.prevent
    >
      <div class="state" aria-live="polite">
        <span class="sr-only">{{ label }}</span>
        <template v-if="!isConnected">
          <LoaderCircle class="lucide spin" aria-hidden="true" />
          <span aria-hidden="true">Reconnecting</span>
        </template>
        <span v-else-if="unsupported">This browser cannot draw the fluid</span>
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
