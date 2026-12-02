<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { client } from '../lib/supabase.ts'
import { imagesBucket } from '../lib/questions.ts'

const props = defineProps<{ path: string; label: string; thumbnail?: boolean }>()
const frame = ref<HTMLElement>()
const viewer = ref<HTMLDialogElement>()
const visible = ref(!props.thumbnail)
const retry = ref(0)
const url = ref('')
const failed = ref(false)
let observer: IntersectionObserver | undefined

onMounted(() => {
  if (visible.value || !frame.value || !('IntersectionObserver' in window)) {
    visible.value = true
    return
  }
  observer = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return
    visible.value = true
    observer?.disconnect()
  })
  observer.observe(frame.value)
})
onUnmounted(() => observer?.disconnect())

watch([() => props.path, visible, retry], async ([path, show], _, onCleanup) => {
  if (!show) return
  let disposed = false
  const controller = new AbortController()
  url.value = ''
  failed.value = false
  onCleanup(() => {
    disposed = true
    controller.abort()
    if (url.value) URL.revokeObjectURL(url.value)
  })
  try {
    const { data, error } = await client().storage.from(imagesBucket).download(path, {}, { signal: controller.signal })
    if (error || !data) throw error
    if (!disposed) url.value = URL.createObjectURL(data)
  } catch {
    if (!disposed) failed.value = true
  }
}, { immediate: true })
</script>

<template>
  <div ref="frame" :class="thumbnail ? 'thumbnail' : 'question-image'">
    <template v-if="url && !failed">
      <img v-if="thumbnail" :src="url" :alt="label" @error="failed = true" />
      <template v-else>
        <button class="image-open" type="button" :aria-label="`放大${label}`" @click="viewer?.showModal()">
          <img :src="url" :alt="label" @error="failed = true" />
        </button>
        <dialog ref="viewer" class="image-viewer" :aria-label="label" @click.self="viewer?.close()">
          <div class="row between"><strong>{{ label }}</strong><button type="button" class="button quiet" @click="viewer?.close()">关闭</button></div>
          <img :src="url" :alt="label" />
        </dialog>
      </template>
    </template>
    <span v-else-if="thumbnail" class="muted small">{{ failed ? '图不可用' : '题图' }}</span>
    <div v-else-if="failed" class="row"><span class="muted">图片加载失败。</span><button class="button quiet" type="button" @click="retry++">重试</button></div>
    <span v-else class="muted small">正在加载{{ label }}…</span>
  </div>
</template>
