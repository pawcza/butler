<script setup lang="ts">
/* What was asked and answered, in big type over the shape. */
import { renderInlineMarkdown, type TextMark } from '~/shared/text'
import type { SpeechProgress } from '~/utils/speech-player'
import type { Turn } from '~/utils/turn'

const props = defineProps<{
  visible: boolean
  /** The turn to show, or none yet while the first words are being heard. */
  turn: Turn | null
  listening: boolean
  /** Speech is playing or on its way: words not reached yet stay faint. */
  speaking: boolean
  speech: SpeechProgress | null
  /** It is over and will leave by itself. */
  counting: boolean
}>()

const emit = defineEmits<{ dismiss: [] }>()

const question = computed(() => props.turn?.question?.text ?? '')
const replies = computed(() => (props.listening ? [] : props.turn?.replies.filter((r) => r.text) ?? []))
/** The question is the big text until there is an answer to put there. */
const heard = computed(() => props.listening)

/** A paragraph's HTML with every word wrapped, marked as said or as the one being said. */
function words(id: string, text: string, live: boolean): string {
  const spokenTo = props.speech?.spoken[id] ?? 0
  const now = props.speech?.word?.blockId === id ? props.speech.word.start : -1
  const marks: TextMark[] = [...text.matchAll(/\S+/g)].map((match) => {
    const start = match.index, end = start + match[0].length
    const className = start === now ? 'w said now' : !live || end <= spokenTo ? 'w said' : 'w'
    return { start, end, className }
  })
  return renderInlineMarkdown(text, marks)
}

const bodyEl = ref<HTMLElement | null>(null)
const textEl = ref<HTMLElement | null>(null)

/** The largest size at which the whole text fits; a very long one stops shrinking and scrolls. */
function fit(): void {
  const body = bodyEl.value, el = textEl.value
  if (!body || !el) return
  let low = 24, high = window.innerWidth < 600 ? 60 : 88
  while (high - low > 1) {
    const mid = (low + high) >> 1
    el.style.fontSize = `${mid}px`
    const tooWide = [...el.querySelectorAll<HTMLElement>('.w')].some((w) => w.offsetWidth > el.clientWidth)
    if (el.offsetHeight <= (body.clientHeight - 72) * 0.98 && !tooWide) low = mid
    else high = mid
  }
  el.style.fontSize = `${low}px`
}

const content = computed(() => (heard.value ? question.value : replies.value.map((r) => r.text).join('\n')))
watch([content, () => props.visible], () => nextTick(fit))
onMounted(() => window.addEventListener('resize', fit))
onUnmounted(() => window.removeEventListener('resize', fit))

// a long answer follows the voice
watch(() => props.speech?.word?.start, () => nextTick(() => {
  const body = bodyEl.value, word = textEl.value?.querySelector<HTMLElement>('.now')
  if (!body || !word) return
  const off = word.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight / 2
  if (Math.abs(off) > body.clientHeight / 3) body.scrollBy({ top: off, behavior: 'smooth' })
}))

function onClick(e: MouseEvent): void {
  if (!(e.target instanceof Element && e.target.closest('a'))) emit('dismiss')
}
</script>

<template>
  <section class="over" :class="{ on: visible }" :inert="!visible" aria-live="polite" @click="onClick">
    <div class="top">
      <p class="q">{{ heard ? '' : question }}</p>
      <svg v-if="counting && visible" class="ring" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14" /></svg>
    </div>
    <ToolChips :tools="listening ? [] : turn?.tools ?? []" />
    <div ref="bodyEl" class="body">
      <div ref="textEl" class="a">
        <template v-if="heard">
          <p v-if="question" v-html="words('heard', question, false)" />
          <p v-else class="waiting">Listening</p>
        </template>
        <template v-else>
          <p v-for="reply in replies" :key="reply.id" v-html="words(reply.id, reply.text, speaking)" />
        </template>
      </div>
    </div>
  </section>
</template>
