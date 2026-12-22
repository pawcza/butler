<script setup lang="ts">
import { MessagesSquare, Plus, Search, Trash2, X } from 'lucide-vue-next'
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

const dialogEl = ref<HTMLDialogElement | null>(null)
const searchEl = ref<HTMLInputElement | null>(null)
const titleEl = ref<HTMLElement | null>(null)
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

async function open(): Promise<void> {
  query.value = ''
  doomed.value = null
  dialogEl.value?.showModal()
  // on a phone, focusing the search would throw the keyboard over the list
  ;(matchMedia('(hover: hover)').matches ? searchEl.value : titleEl.value)?.focus()
  void load()
  if (!me.value) {
    $fetch<{ enabled: boolean; name: string | null }>('/api/me')
      .then((data) => { me.value = data })
      .catch(() => {})
  }
}

const close = (): void => dialogEl.value?.close()

function startNew(): void {
  if (props.disabled) return
  emit('new')
  close()
}

function pick(id: string): void {
  if (props.disabled) return
  emit('open', id)
  close()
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

/** The longer the chat, the bigger its drop. */
const bead = (count: number): string => `${Math.min(20, 7 + Math.sqrt(count) * 2.6)}px`
const stamp = (conv: ConversationSummary): string =>
  `${chatStamp(new Date(conv.lastMessageAt))} · ${conv.messageCount} ${conv.messageCount === 1 ? 'message' : 'messages'}`

/** Arrows walk the list; Enter in the search opens the first match. */
function onKeyDown(e: KeyboardEvent): void {
  const rows = [...(dialogEl.value?.querySelectorAll<HTMLButtonElement>('.open') ?? [])]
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
  <button type="button" class="chats" aria-haspopup="dialog" @click="open">
    <MessagesSquare class="lucide" aria-hidden="true" />Chats
  </button>

  <!-- on body, so the header's button styles don't reach inside -->
  <ClientOnly><Teleport to="body">
  <dialog ref="dialogEl" aria-labelledby="chats-title" @click.self="close" @keydown="onKeyDown">
      <div class="sheet">
        <div class="sheethead">
          <h2 id="chats-title" ref="titleEl" tabindex="-1">Chats</h2>
          <button type="button" class="newchat" :disabled="disabled" @click="startNew">
            <Plus class="lucide" aria-hidden="true" />New chat
          </button>
          <button type="button" class="close" aria-label="Close" @click="close"><X class="lucide" aria-hidden="true" /></button>
        </div>
        <label class="find">
          <Search aria-hidden="true" />
          <input ref="searchEl" v-model="query" type="search" placeholder="Search chats" aria-label="Search chats" autocomplete="off">
        </label>
        <div class="chatlist">
          <p v-if="loadError" class="none" role="alert">{{ loadError }}</p>
          <p v-else-if="!loading && groups.length === 0" class="none">
            {{ query.trim() ? 'No chat matches that.' : 'No chats yet.' }}
          </p>
          <template v-for="[group, list] in groups" :key="group">
            <h3>{{ group }}</h3>
            <ul>
              <li v-for="conv in list" :key="conv.id" :class="{ on: conv.id === activeId }" @mouseleave="doomed = null">
                <button type="button" class="open" :disabled="disabled" :aria-current="conv.id === activeId" @click="pick(conv.id)">
                  <span class="bead"><i :style="{ '--d': bead(conv.messageCount) }" /></span>
                  <span class="text"><b>{{ conv.title ?? 'Untitled' }}</b><small>{{ stamp(conv) }}</small></span>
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
          <button v-if="hasMore" type="button" class="older" :disabled="loading" @click="load(true)">
            {{ loading ? 'Loading…' : 'Older chats' }}
          </button>
        </div>
        <div v-if="me?.enabled" class="account">
          <span>{{ me.name }}</span>
          <a href="/auth/logout">Sign out</a>
        </div>
      </div>
    </dialog>
  </Teleport></ClientOnly>
</template>
