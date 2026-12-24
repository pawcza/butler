<script setup lang="ts">
import { renderInlineMarkdown } from '~/shared/text'
import type { Turn } from '~/utils/turn'

const props = defineProps<{ turns: Turn[] }>()

const column = ref<HTMLElement | null>(null)
const toEnd = () => nextTick(() => column.value?.scrollTo({ top: column.value.scrollHeight }))
onMounted(toEnd)
watch(() => props.turns.length, toEnd)
</script>

<template>
  <section class="sheet" aria-label="This conversation">
    <div ref="column" class="column">
      <h2 class="big">This chat</h2>
      <p v-if="!turns.length" class="none">Nothing said yet.</p>
      <article v-for="turn in turns" :key="turn.id">
        <h3 v-if="turn.question">{{ turn.question.text }}</h3>
        <ToolChips :tools="turn.tools" />
        <p v-for="reply in turn.replies" :key="reply.id" class="msg" v-html="renderInlineMarkdown(reply.text)" />
      </article>
    </div>
  </section>
</template>
