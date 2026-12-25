<script setup lang="ts">
import { History, Keyboard, LoaderCircle, Maximize, MessagesSquare, Minimize, TriangleAlert, Volume2, VolumeX } from 'lucide-vue-next'
import type { ShapeName } from '~/utils/fluid/shapes'
import type { FluidState } from '~/utils/fluid/state'
import { toolKind } from '~/utils/tool-label'
import { turnsOf } from '~/utils/turn'

const {
  state,
  isConnected,
  error,
  chatLog,
  conversationId,
  conversationTitle,
  isTalking,
  isSending,
  newConversation,
  openConversation,
  forgetConversation,
  sendCommand,
  startTalking,
  stopTalking,
  isProcessingWake,
  isWakeListening,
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
  if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {})
  else document.exitFullscreen().catch(() => {})
}
const onFullscreen = () => { isFullscreen.value = !!document.fullscreenElement }
onMounted(() => document.addEventListener('fullscreenchange', onFullscreen))
onUnmounted(() => document.removeEventListener('fullscreenchange', onFullscreen))

const canInteract = computed(() => isConnected.value && state.value === 'IDLE')

// Minimum hold time (ms) to avoid sending near-empty audio on accidental clicks
const MIN_HOLD_MS = 300
let pressStartedAt = 0

// Virtual display state — resolves the client's own capture into display states.
// Server LISTENING = transcribing audio (processing phase) → show as THINKING.
// A held talk control (or the window a bare wake word opens) → LISTENING at once, whatever the server
// still says. A release with speech in it → THINKING at once, though the capture runs on a moment.
const activeState = computed<FluidState>(() => {
  if (isTalking.value || isWakeListening.value) return 'LISTENING'
  if (isSending.value || isProcessingWake.value) return 'THINKING'
  if (state.value === 'LISTENING') return 'THINKING'
  if (state.value === 'EXECUTING') return 'THINKING'
  return state.value
})
const listening = computed(() => activeState.value === 'LISTENING')

/* ---------- panes: the full-screen places the header and the dock open ---------- */

type Pane = 'history' | 'chats' | 'volume'
const pane = ref<Pane | null>(null)
const typing = ref(false)

function show(next: Pane): void {
  pane.value = pane.value === next ? null : next
  typing.value = false
}
function closeAll(): void {
  pane.value = null
  typing.value = false
}

/* ---------- the exchange in big type ---------- */

/** How long it stays once Butler has finished. */
const LINGER_MS = 10_000
const busy = computed(() => activeState.value !== 'IDLE' || isStreaming.value || isSpeaking.value)
const turns = computed(() => turnsOf(chatLog.value, busy.value))
const overlay = ref(false)
const counting = ref(false)
/** The exchange that was on screen when the latest capture began: it is not what is being heard now. */
const earlier = ref<string | null>(null)
let entries = 0
let leaving: ReturnType<typeof setTimeout> | undefined

const current = computed(() => {
  const last = turns.value.at(-1) ?? null
  // until something of this capture arrives, the exchange before it is not shown again
  return last?.id === earlier.value ? null : last
})

function open(): void {
  clearTimeout(leaving)
  counting.value = false
  overlay.value = true
}
function dismiss(): void {
  clearTimeout(leaving)
  counting.value = false
  overlay.value = false
}

watch(busy, (now) => {
  if (now) {
    entries = chatLog.value.length
    open()
  } else if (chatLog.value.length === entries) {
    // nothing came of it, such as a press too short to send
    dismiss()
  } else if (overlay.value) {
    counting.value = true
    leaving = setTimeout(dismiss, LINGER_MS)
  }
})
watch(listening, (now) => {
  if (!now) return
  earlier.value = turns.value.at(-1)?.id ?? null
  closeAll()
  open()
})
onUnmounted(() => clearTimeout(leaving))

/* ---------- notices ---------- */

// a page just opened is not yet "offline"
const offline = ref(false)
let settling: ReturnType<typeof setTimeout> | undefined
watch(isConnected, (connected) => {
  clearTimeout(settling)
  if (connected) offline.value = false
  else settling = setTimeout(() => { offline.value = true; closeAll() }, 1200)
}, { immediate: true })
onUnmounted(() => clearTimeout(settling))

const dismissed = ref<string | null>(null)
watch(error, () => { dismissed.value = null })
const problem = computed(() => (error.value && error.value !== dismissed.value ? error.value : null))
const unsupported = ref(false)
const stageEl = ref<HTMLElement | null>(null)

/* ---------- the shape ---------- */

const TOOL_SHAPE: Record<ReturnType<typeof toolKind>, ShapeName | null> = { light: 'bulb', calendar: 'grid', search: 'globe', timer: 'glass', other: null }

/** What the liquid turns into when a place or a tool asks for its own shape. */
const shape = computed<ShapeName | null>(() => {
  if (offline.value) return 'broken'
  if (problem.value) return 'jack'
  if (listening.value) return null
  if (pane.value) return ({ history: 'coil', chats: 'stack', volume: 'bars' } as const)[pane.value]
  if (typing.value) return 'slab'
  const running = activeState.value === 'THINKING' ? turns.value.at(-1)?.tools.find((t) => t.status === 'busy') : undefined
  return running ? TOOL_SHAPE[toolKind(running.name)] : null
})
/** Where a pane has its own words, the shape moves up out of their way. */
const high = computed(() => offline.value || !!problem.value || !!pane.value)
const dark = computed(() => high.value || overlay.value)

/* ---------- talking and cutting ---------- */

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
const HOLD_AFTER_MS = 120
const LATE_DRAG_MS = 1200
const SWIPE_PX = 10
const LATE_SWIPE_PX = 40
/** Where a press belongs to something else. */
const CONTROLS = 'button, header, .dock, .over.on, .sheet, .notice, input, a'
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

function handleKeyDown(e: KeyboardEvent): void {
  if (e.code === 'Escape') {
    if (isSpeaking.value) stopSpeaking()
    else if (pane.value || typing.value) closeAll()
    else dismiss()
    return
  }
  if (e.target instanceof Element && e.target.closest('input, header, .sheet')) return
  if (e.code === 'Space' && !e.repeat) {
    e.preventDefault()
    beginSpeaking()
  }
}

function handleKeyUp(e: KeyboardEvent): void {
  if (e.code === 'Space') onPressEnd()
}

const POINTER = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp]] as const
onMounted(() => {
  for (const [type, handler] of POINTER) window.addEventListener(type, handler)
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('keyup', handleKeyUp)
})
onUnmounted(() => {
  for (const [type, handler] of POINTER) window.removeEventListener(type, handler)
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('keyup', handleKeyUp)
})

function send(text: string): void {
  if (sendCommand(text)) typing.value = false
}

function openChat(id: string): void {
  void openConversation(id)
  pane.value = 'history'
}

function startChat(): void {
  newConversation()
  dismiss()
  closeAll()
}

/** Said to screen readers only: on screen the shape itself tells the state. */
const LABELS: Record<FluidState, string> = { IDLE: 'Ready', LISTENING: 'Listening', THINKING: 'Thinking', SPEAKING: 'Speaking' }
const label = computed(() => {
  if (!isConnected.value) return 'Offline'
  if (activeState.value === 'SPEAKING' && isPaused.value) return 'Paused'
  return LABELS[activeState.value]
})
</script>

<template>
  <ClientOnly>
    <FluidScene ref="scene" :state="activeState" :shape="shape" :level="volume" :stage="stageEl" @unsupported="unsupported = true" />
  </ClientOnly>

  <div ref="stageEl" class="stage" :class="{ high }" @contextmenu.prevent />
  <p class="sr-only" aria-live="polite">{{ label }}</p>
  <p v-if="unsupported" class="unsupported">This browser cannot draw the fluid</p>

  <header :class="{ light: dark }">
    <b>Butler</b>
    <button type="button" class="icon" aria-label="This conversation" :aria-pressed="pane === 'history'" @click="show('history')"><History aria-hidden="true" /></button>
    <button type="button" class="icon" aria-label="All chats" :aria-pressed="pane === 'chats'" @click="show('chats')"><MessagesSquare aria-hidden="true" /></button>
    <button type="button" class="icon" aria-label="Volume" :aria-pressed="pane === 'volume'" @click="show('volume')">
      <component :is="volume === 0 ? VolumeX : Volume2" aria-hidden="true" />
    </button>
    <button type="button" class="icon" :aria-label="isFullscreen ? 'Leave full screen' : 'Full screen'" @click="toggleFullscreen">
      <component :is="isFullscreen ? Minimize : Maximize" aria-hidden="true" />
    </button>
  </header>

  <!-- ClientOnly: built from the URL and the WebSocket, so SSR would mismatch. -->
  <ClientOnly>
    <SpokenOverlay
      :visible="overlay && !pane && !offline && !problem" :turn="current" :listening="listening"
      :speaking="isSpeaking || isStreaming" :speech="speechProgress" :counting="counting" @dismiss="dismiss"
    />
    <HistoryPane v-if="pane === 'history'" :turns="turns" :title="conversationTitle ?? turns[0]?.question?.text ?? 'New chat'" />
    <ChatsPane
      v-if="pane === 'chats'" :active-id="conversationId" :disabled="!canInteract"
      @open="openChat" @new="startChat" @deleted="forgetConversation"
    />
    <VolumePane v-if="pane === 'volume'" :volume="volume" @update:volume="setVolume" />
  </ClientOnly>

  <section v-if="offline" class="notice" role="status">
    <LoaderCircle class="spin" aria-hidden="true" />
    <h2 class="big">Reconnecting</h2>
    <p>Butler lost the connection and is trying again.</p>
  </section>
  <section v-else-if="problem" class="notice error" role="alert" @click="dismissed = problem">
    <TriangleAlert aria-hidden="true" />
    <h2 class="big">{{ problem }}</h2>
    <button type="button" class="pill" @click="typing = true"><Keyboard aria-hidden="true" />Type instead</button>
  </section>

  <ActionDock
    :class="{ light: dark }" :typing="typing" :pane="!!pane" :listening="listening" :speaking="isSpeaking" :playing="isPlaying"
    :paused="isPaused" :working="isStreaming || activeState === 'THINKING'" :can-send="canInteract" :online="isConnected"
    @press-start="closeAll(); beginSpeaking()" @press-end="onPressEnd" @send="send" @type="typing = true; dismiss()"
    @close="closeAll" @pause="isPaused ? resumeSpeaking() : pauseSpeaking()" @stop="stopSpeaking()"
  />
</template>
