<script setup lang="ts">
import { X } from 'lucide-vue-next'
/* What was asked and answered, in big type over the shape. */
import { WARMING_LABEL } from '~/shared/speech'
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
  /** What is going on while there is nothing to hear yet, or ''. */
  doing: string
  /** It is over, so it can be put away. */
  closable: boolean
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

// each exchange is read from its top
watch(() => props.turn?.id, () => nextTick(() => bodyEl.value?.scrollTo({ top: 0 })))

// a long answer follows the voice
watch(() => props.speech?.word?.start, () => nextTick(() => {
  const body = bodyEl.value, word = textEl.value?.querySelector<HTMLElement>('.now')
  if (!body || !word) return
  const off = word.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight / 2
  if (Math.abs(off) > body.clientHeight / 3) body.scrollBy({ top: off, behavior: 'smooth' })
}))

/** A picture its site no longer serves leaves no broken box behind. */
function dropPicture(e: Event): void {
  if (e.target instanceof HTMLImageElement) e.target.remove()
}

function onClick(e: MouseEvent): void {
  if (!(e.target instanceof Element && e.target.closest('a'))) emit('dismiss')
}
</script>

<template>
  <section class="over" :class="{ on: visible }" :inert="!visible" aria-live="polite" @click="onClick">
    <div class="top">
      <p class="q">{{ heard ? '' : question }}</p>
      <button v-if="closable" type="button" class="shut" aria-label="Close (Escape)" @click.stop="emit('dismiss')"><X aria-hidden="true" /></button>
    </div>
    <ToolChips :tools="listening ? [] : turn?.tools.filter((t) => t.name !== WARMING_LABEL) ?? []" />
    <p class="doing">{{ doing }}</p>
    <div ref="bodyEl" class="body">
      <div ref="textEl" class="a" @error.capture="dropPicture">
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
