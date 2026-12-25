<script setup lang="ts">
import { renderInlineMarkdown } from '~/shared/text'
import { messageStamp } from '~/utils/chat-dates'
import type { Turn } from '~/utils/turn'

const props = defineProps<{ turns: Turn[]; title: string }>()

const column = ref<HTMLElement | null>(null)
const toEnd = () => nextTick(() => column.value?.scrollTo({ top: column.value.scrollHeight }))
onMounted(toEnd)
watch(() => props.turns.length, toEnd)
</script>

<template>
  <section class="sheet" aria-label="This conversation">
    <div class="pinned">
      <div class="tabs-room" />
      <h2 class="big title">{{ title }}</h2>
    </div>
    <div ref="column" class="column">
      <p v-if="!turns.length" class="none">Nothing said yet.</p>
      <article v-for="turn in turns" :key="turn.id">
        <template v-if="turn.question">
          <p class="who">You<time>{{ messageStamp(new Date(turn.question.at)) }}</time></p>
          <h3>{{ turn.question.text }}</h3>
        </template>
        <p v-if="turn.tools.length || turn.replies.length" class="who butler">
          Butler<time v-if="turn.replies[0]">{{ messageStamp(new Date(turn.replies[0].at)) }}</time>
        </p>
        <ToolChips :tools="turn.tools" expandable />
        <p v-for="reply in turn.replies" :key="reply.id" class="msg" v-html="renderInlineMarkdown(reply.text)" @error.capture="($event.target as HTMLElement).remove()" />
      </article>
    </div>
  </section>
</template>
