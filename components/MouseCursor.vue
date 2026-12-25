<script setup lang="ts">
/*
 * The mouse, literally: the thing the droplets are afraid of. It stands in for the pointer over the bare
 * page only, shaped like one with its nose as the tip, and turns to face the way it is going: over anything to press or read, the ordinary cursor comes back.
 */
const body = ref<HTMLElement | null>(null)

/** Where a pointer is for something else than playing. */
const BUSY = 'button, a, input, pre, .sheet, .over.on, .notice'

let at: [number, number] | null = null
/** Degrees from facing up; it starts at a pointer's slant. */
let heading = -28
let rest: ReturnType<typeof setTimeout> | undefined

const hide = () => {
  body.value?.classList.remove('on')
  document.documentElement.classList.remove('mousing')
  at = null
}

function follow(e: PointerEvent): void {
  const el = body.value
  if (!el || e.pointerType !== 'mouse' || (e.target as Element).closest?.(BUSY)) return hide()
  const dx = at ? e.clientX - at[0] : 0, dy = at ? e.clientY - at[1] : 0
  at = [e.clientX, e.clientY]
  el.style.translate = `${e.clientX}px ${e.clientY}px`
  // turn the short way round towards where it is going; tiny moves would only make it jitter
  if (Math.hypot(dx, dy) > 2) {
    const to = Math.atan2(dx, -dy) * 180 / Math.PI
    heading += ((to - heading + 540) % 360 - 180) * 0.35
    el.style.setProperty('--heading', `${heading}deg`)
    el.classList.add('running')
    clearTimeout(rest)
    rest = setTimeout(() => el.classList.remove('running'), 140)
  }
  el.classList.add('on')
  document.documentElement.classList.add('mousing')
}

const left = (e: PointerEvent) => { if (e.relatedTarget === null) hide() }

onMounted(() => {
  window.addEventListener('pointermove', follow, { passive: true })
  window.addEventListener('pointerout', left, { passive: true })
})

onUnmounted(() => {
  window.removeEventListener('pointermove', follow)
  window.removeEventListener('pointerout', left)
  hide()
})
</script>

<template>
  <div ref="body" class="mouse" aria-hidden="true">
    <svg viewBox="0 0 28 44">
      <path class="tail" d="M14 29c0 5 6 5 4 9s-7 2-6 5" />
      <circle class="ear" cx="4.8" cy="17.5" r="5.4" /><circle class="ear" cx="23.2" cy="17.5" r="5.4" />
      <!-- the tip of the nose is the pointer -->
      <path class="coat" d="M14 2c2 2 9 13 9 20 0 5-4 8-9 8s-9-3-9-8C5 15 12 4 14 2Z" />
    </svg>
  </div>
</template>

<style>
html.mousing, html.mousing .stage { cursor: none }
.mouse { position: fixed; z-index: 20; left: 0; top: 0; width: 0; height: 0; pointer-events: none; opacity: 0; transition: opacity .12s }
.mouse.on { opacity: 1 }
.mouse svg { position: absolute; width: 26px; height: 40.9px; left: -13px; top: -1.9px; overflow: visible; transform-origin: 13px 1.9px; rotate: var(--heading, -28deg) }
.mouse .coat, .mouse .ear { fill: #16131c; stroke: #fffaf0; stroke-width: 2.2; stroke-linejoin: round }
.mouse .tail { fill: none; stroke: #16131c; stroke-width: 2.6; stroke-linecap: round; transform-origin: 14px 29px }
.mouse.running .tail { animation: swish .18s ease-in-out infinite alternate }
@keyframes swish { from { rotate: -18deg } to { rotate: 18deg } }
</style>
