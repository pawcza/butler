<script setup lang="ts">
import { Plus, Search, Trash2 } from 'lucide-vue-next'
import { chatGroup, chatStamp, type ChatGroup } from '~/utils/chat-dates'
import type { ConversationPage, ConversationSummary } from '~/shared/types'

const props = defineProps<{
  activeId: string | null
  /** Busy answering — switching threads mid-turn would split it across two. */
  disabled: boolean
}>()

const emit = defineEmits<{
  open: [id: string]
  new: []
  deleted: [id: string]
}>()

const searchEl = ref<HTMLInputElement | null>(null)
const root = ref<HTMLElement | null>(null)
const query = ref('')
/** The chat whose bin has been pressed once, waiting to be confirmed. */
const doomed = ref<string | null>(null)

const items = ref<ConversationSummary[]>([])
const hasMore = ref(false)
const loading = ref(false)
const loadError = ref<string | null>(null)
const me = ref<{ enabled: boolean; name: string | null } | null>(null)

async function load(more = false): Promise<void> {
  loading.value = true
  loadError.value = null
  try {
    const before = more ? items.value.at(-1)?.lastMessageAt : undefined
    const page = await $fetch<ConversationPage>('/api/conversations', {
      query: before ? { before } : {},
    })
    items.value = more ? [...items.value, ...page.items] : page.items
    hasMore.value = page.hasMore
  } catch {
    loadError.value = 'Could not load conversations'
  } finally {
    loading.value = false
  }
}

const groups = computed(() => {
  const wanted = query.value.trim().toLowerCase()
  const found = items.value.filter((c) => (c.title ?? 'Untitled').toLowerCase().includes(wanted))
  const byGroup = new Map<ChatGroup, ConversationSummary[]>()
  for (const conv of found) {
    const group = chatGroup(new Date(conv.lastMessageAt))
    byGroup.set(group, [...(byGroup.get(group) ?? []), conv])
  }
  return [...byGroup]
})

onMounted(() => {
  // on a phone, focusing the search would throw the keyboard over the list
  if (matchMedia('(hover: hover)').matches) searchEl.value?.focus()
  void load().then(showActive)
  $fetch<{ enabled: boolean; name: string | null }>('/api/me')
    .then((data) => { me.value = data })
    .catch(() => {})
})

/** Opens the list at the chat in use, fetching older pages if it is further back. */
async function showActive(): Promise<void> {
  if (!props.activeId) return
  for (let page = 0; page < 10 && hasMore.value && !items.value.some((c) => c.id === props.activeId); page++) await load(true)
  await nextTick()
  root.value?.querySelector('.chat.current')?.scrollIntoView({ block: 'center' })
}

function startNew(): void {
  if (props.disabled) return
  emit('new')
}

function pick(id: string): void {
  if (props.disabled) return
  emit('open', id)
}

async function remove(conv: ConversationSummary): Promise<void> {
  if (doomed.value !== conv.id) {
    doomed.value = conv.id
    return
  }
  doomed.value = null
  try {
    await $fetch(`/api/conversations/${encodeURIComponent(conv.id)}`, { method: 'DELETE' })
    items.value = items.value.filter((c) => c.id !== conv.id)
    emit('deleted', conv.id)
    searchEl.value?.focus()
  } catch {
    loadError.value = 'Could not delete that conversation'
  }
}

const stamp = (conv: ConversationSummary): string =>
  `${chatStamp(new Date(conv.lastMessageAt))} · ${conv.messageCount} ${conv.messageCount === 1 ? 'message' : 'messages'}`

/** Arrows walk the list; Enter in the search opens the first match. */
function onKeyDown(e: KeyboardEvent): void {
  const rows = [...(root.value?.querySelectorAll<HTMLButtonElement>('.open') ?? [])]
  const at = rows.indexOf(document.activeElement as HTMLButtonElement)
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    rows[Math.min(rows.length - 1, at + 1)]?.focus()
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    if (at > 0) rows[at - 1]?.focus()
    else searchEl.value?.focus()
  } else if (e.key === 'Enter' && document.activeElement === searchEl.value) {
    e.preventDefault()
    rows[0]?.click()
  }
}
</script>

<template>
  <section ref="root" class="sheet" aria-label="All chats" @keydown="onKeyDown">
    <div class="pinned">
      <div class="tabs-room" />
      <div class="heading">
        <h2 class="big">Chats</h2>
        <button type="button" class="pill" :disabled="disabled" @click="startNew"><Plus aria-hidden="true" />New chat</button>
      </div>
      <label class="find">
        <Search aria-hidden="true" />
        <input ref="searchEl" v-model="query" type="search" placeholder="Search chats" aria-label="Search chats" autocomplete="off">
      </label>
    </div>
    <div class="column">
      <p v-if="loadError" class="none" role="alert">{{ loadError }}</p>
      <p v-else-if="!loading && groups.length === 0" class="none">{{ query.trim() ? 'No chat matches that.' : 'No chats yet.' }}</p>
      <template v-for="[group, list] in groups" :key="group">
        <h3 class="day">{{ group }}</h3>
        <ul>
          <li v-for="conv in list" :key="conv.id" class="chat" :class="{ current: conv.id === activeId }" @mouseleave="doomed = null">
            <button type="button" class="open" :disabled="disabled" :aria-current="conv.id === activeId" @click="pick(conv.id)">
              <strong>{{ conv.title ?? 'Untitled' }}</strong><small>{{ stamp(conv) }}</small>
            </button>
            <button
              type="button" class="del" :class="{ sure: doomed === conv.id }"
              :aria-label="`${doomed === conv.id ? 'Confirm deleting' : 'Delete'} ${conv.title ?? 'Untitled'}`"
              @click="remove(conv)" @blur="doomed = null"
            >
              <template v-if="doomed === conv.id">Delete?</template>
              <Trash2 v-else aria-hidden="true" />
            </button>
          </li>
        </ul>
      </template>
      <button v-if="hasMore" type="button" class="older" :disabled="loading" @click="load(true)">{{ loading ? 'Loading…' : 'Older chats' }}</button>
      <div v-if="me?.enabled" class="account"><span>{{ me.name }}</span><a href="/auth/logout">Sign out</a></div>
    </div>
  </section>
</template>
