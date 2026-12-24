<script setup lang="ts">
import { ArrowUp, CalendarCheck, Globe, Lightbulb, Mic, Square, Timer, Wrench } from 'lucide-vue-next'
import type { LogItem } from '~/composables/useVoice'
import { renderInlineMarkdown, type TextMark } from '~/shared/text'
import { timeOfDay } from '~/utils/chat-dates'
import { toolKind, toolLabel } from '~/utils/tool-label'
import type { SpeechProgress } from '~/utils/speech-player'

const props = defineProps<{
  log: readonly LogItem[]
  /** How far speech has got, to show which words are read and being read. */
  speech: SpeechProgress | null
  canSend: boolean
  /** What the main button does when the field is empty. */
  mode: 'talk' | 'listening' | 'stop' | 'wait'
}>()

const emit = defineEmits<{
  (e: 'pressStart', ev: PointerEvent): void
  (e: 'pressEnd'): void
  (e: 'stop'): void
  (e: 'send', text: string): void
}>()

const TOOL_ICONS = { calendar: CalendarCheck, light: Lightbulb, search: Globe, timer: Timer, other: Wrench }

/** Tool output is for the model; only a failure is worth showing. */
const rows = computed(() => {
  let speaker: 'you' | 'butler' | null = null
  return props.log
    .filter((item) => item.kind !== 'tool_output' || item.text.startsWith('Error:'))
    .map((item) => {
      const who: 'you' | 'butler' = item.kind === 'user' ? 'you' : 'butler'
      const first = who !== speaker
      speaker = who
      return { item, who, first }
    })
})

/** An exchange is what was asked and all that answered it. */
const turns = computed(() => {
  const list: Array<typeof rows.value> = []
  for (const row of rows.value) {
    if (row.item.kind === 'user' || list.length === 0) list.push([])
    list.at(-1)!.push(row)
  }
  return list
})

/** A reply's HTML. While it is spoken, each word is marked as read or as the one being read. */
function messageHtml(item: LogItem): string {
  const progress = props.speech
  const spokenTo = progress?.spoken[item.id]
  const word = progress?.word?.blockId === item.id ? progress.word : null
  if (spokenTo === undefined && !word) return renderInlineMarkdown(item.text)
  const marks: TextMark[] = []
  for (const match of item.text.matchAll(/\S+/g)) {
    const start = match.index
    const end = start + match[0].length
    if (word && start === word.start) marks.push({ start, end, className: 'speaking' })
    else if (spokenTo !== undefined && end <= spokenTo) marks.push({ start, end, className: 'spoken' })
  }
  return renderInlineMarkdown(item.text, marks)
}

const draft = ref('')
const textareaEl = ref<HTMLTextAreaElement | null>(null)

/** What the button is right now: typed text turns it into Send. */
const button = computed(() => (props.mode !== 'listening' && draft.value.trim() && props.canSend ? 'send' : props.mode))
const LABELS = { talk: 'Hold to speak', send: 'Send', listening: 'Listening', stop: 'Stop', wait: 'Working' }
const placeholder = computed(() =>
  props.mode === 'listening' ? 'Release to send' : props.mode === 'stop' ? 'Hold the button to talk over' : 'Type to Butler')

function onSend(): void {
  const text = draft.value.trim()
  if (!text || !props.canSend) return
  emit('send', text)
  draft.value = ''
  void nextTick(autoResize)
}

function autoResize(): void {
  const el = textareaEl.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 140)}px`
}

function onPointerDown(e: PointerEvent): void {
  if (button.value === 'send' || button.value === 'wait') return
  // keeps the release coming here even when the pointer slides off the button
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  emit('pressStart', e)
}

function onClick(e: MouseEvent): void {
  if (button.value === 'send') onSend()
  // from the keyboard there is no pointer to hold
  else if (button.value === 'stop' && e.detail === 0) emit('stop')
}

const scrollEl = ref<HTMLElement | null>(null)
/** User may have scrolled up to read history — don't yank them back to bottom on each delta. */
const autoStickBottom = ref(true)

function onScroll(): void {
  const el = scrollEl.value
  if (!el) return
  autoStickBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 40
}

// Appends do a smooth scroll for the reveal; mid-stream text growth uses auto to avoid jitter.
let lastSeenLength = 0
watch(
  () => [props.log.length, props.log.at(-1)?.text ?? ''],
  async () => {
    if (!autoStickBottom.value) return
    const appended = props.log.length !== lastSeenLength
    lastSeenLength = props.log.length
    await nextTick()
    scrollEl.value?.scrollTo({ top: scrollEl.value.scrollHeight, behavior: appended ? 'smooth' : 'auto' })
  },
)
</script>

<template>
  <main class="talk">
    <div ref="scrollEl" class="log" @scroll="onScroll">
      <div v-for="turn in turns" :key="turn[0]!.item.id" class="turn">
        <template v-for="{ item, who, first } in turn" :key="item.id">
          <div v-if="first" class="who" :class="who">
            {{ who === 'you' ? 'You' : 'Butler' }}<time>{{ timeOfDay(new Date(item.at)) }}</time>
          </div>
          <div v-if="item.kind === 'user'" class="msg user" :class="{ partial: item.streaming }">{{ item.text }}</div>
          <div v-else-if="item.kind === 'message'" class="msg" v-html="messageHtml(item)" />
          <div v-else class="tool" :class="{ failed: item.kind === 'tool_output' }" :title="item.text">
            <component :is="TOOL_ICONS[toolKind(item.tool ?? '')]" class="lucide" aria-hidden="true" />
            {{ item.kind === 'tool_output' ? 'That did not work' : toolLabel(item.tool ?? 'tool') }}
          </div>
        </template>
      </div>
    </div>

    <form :data-mode="button" @submit.prevent="onSend">
      <textarea
        ref="textareaEl" v-model="draft" rows="1" :placeholder="placeholder" aria-label="Message"
        @input="autoResize" @keydown.enter.exact.prevent="onSend"
      />
      <button
        type="button" class="hold" :disabled="button === 'wait'"
        @pointerdown="onPointerDown" @pointerup="emit('pressEnd')" @pointercancel="emit('pressEnd')"
        @click="onClick" @contextmenu.prevent
      >
        <Mic v-if="button === 'talk' || button === 'wait'" class="lucide" aria-hidden="true" />
        <ArrowUp v-else-if="button === 'send'" class="lucide" aria-hidden="true" />
        <Square v-else-if="button === 'stop'" class="lucide" fill="currentColor" aria-hidden="true" />
        <span v-else class="bars" aria-hidden="true"><i /><i /><i /><i /></span>
        <span>{{ LABELS[button] }}</span>
      </button>
    </form>
  </main>
</template>
