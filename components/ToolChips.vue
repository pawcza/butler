<script setup lang="ts">
import { CalendarCheck, Check, ChevronDown, Globe, Lightbulb, LoaderCircle, Timer, Wrench, X } from 'lucide-vue-next'
import { toolKind, toolLabel } from '~/utils/tool-label'
import type { ToolCall } from '~/utils/turn'

defineProps<{
  tools: ToolCall[]
  /** A tap shows what a tool returned. */
  expandable?: boolean
}>()

const open = ref<string | null>(null)

const KINDS = { calendar: CalendarCheck, light: Lightbulb, search: Globe, timer: Timer, other: Wrench }
const STATUS = { busy: LoaderCircle, done: Check, failed: X }
</script>

<template>
  <ul v-if="tools.length" class="tools">
    <li v-for="tool in tools" :key="tool.id" :data-status="tool.status" :class="{ open: open === tool.id }">
      <component
        :is="expandable && tool.output ? 'button' : 'div'" class="chip" :type="expandable && tool.output ? 'button' : undefined"
        :aria-expanded="expandable && tool.output ? open === tool.id : undefined" @click="open = open === tool.id || !tool.output ? null : tool.id"
      >
        <component :is="KINDS[toolKind(tool.name)]" aria-hidden="true" />
        <span>{{ toolLabel(tool.name) }}</span>
        <component :is="STATUS[tool.status]" class="status" :aria-label="tool.status" />
        <ChevronDown v-if="expandable && tool.output" class="more" aria-hidden="true" />
      </component>
      <pre v-if="expandable && open === tool.id">{{ tool.output }}</pre>
    </li>
  </ul>
</template>
