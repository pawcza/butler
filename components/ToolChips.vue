<script setup lang="ts">
import { CalendarCheck, Check, Globe, Lightbulb, LoaderCircle, Timer, Wrench, X } from 'lucide-vue-next'
import { toolKind, toolLabel } from '~/utils/tool-label'
import type { ToolCall } from '~/utils/turn'

defineProps<{ tools: ToolCall[] }>()

const KINDS = { calendar: CalendarCheck, light: Lightbulb, search: Globe, timer: Timer, other: Wrench }
const STATUS = { busy: LoaderCircle, done: Check, failed: X }
</script>

<template>
  <ul v-if="tools.length" class="tools">
    <li v-for="tool in tools" :key="tool.id" :data-status="tool.status">
      <component :is="KINDS[toolKind(tool.name)]" aria-hidden="true" />
      <span>{{ toolLabel(tool.name) }}</span>
      <component :is="STATUS[tool.status]" class="status" :aria-label="tool.status" />
    </li>
  </ul>
</template>
