<script setup lang="ts">
/* This chat and the list of them are two sides of one place. */
defineProps<{ current: 'history' | 'chats' }>()
const emit = defineEmits<{ go: [pane: 'history' | 'chats'] }>()

const TABS = [['history', 'This chat'], ['chats', 'All chats']] as const
</script>

<template>
  <div class="tabs-line">
    <nav class="tabs" :class="{ second: current === 'chats' }" aria-label="Chats">
      <button v-for="[pane, label] in TABS" :key="pane" type="button" :aria-current="current === pane ? 'page' : undefined" @click="emit('go', pane)">
        {{ label }}
      </button>
    </nav>
  </div>
</template>
