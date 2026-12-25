<script setup lang="ts">
import { renderInlineMarkdown } from '~/shared/text'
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
      <h2 class="big title">{{ title }}</h2>
    </div>
    <div ref="column" class="column">
      <p v-if="!turns.length" class="none">Nothing said yet.</p>
      <article v-for="turn in turns" :key="turn.id">
        <h3 v-if="turn.question">{{ turn.question.text }}</h3>
        <ToolChips :tools="turn.tools" />
        <p v-for="reply in turn.replies" :key="reply.id" class="msg" v-html="renderInlineMarkdown(reply.text)" />
      </article>
    </div>
  </section>
</template>
