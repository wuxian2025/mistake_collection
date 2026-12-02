<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref } from 'vue'
import Cropper from 'cropperjs'
import { errorText } from '../lib/questions.ts'
import { checkedImageUrl, maxImageBytes, maxImageEdge } from '../lib/questionImages.ts'

const props = defineProps<{ source: Blob }>()
const emit = defineEmits<{ cancel: []; apply: [Blob] }>()
const dialog = ref<HTMLDialogElement>()
const original = ref<HTMLImageElement>()
const stage = ref<HTMLElement>()
const sourceUrl = ref('')
const previewUrl = ref('')
const ready = ref(false)
const busy = ref(false)
const error = ref('')
let cropper: Cropper | undefined
let preview: Blob | undefined
let disposed = false

onMounted(async () => {
  dialog.value?.showModal()
  try {
    const { url } = await checkedImageUrl(props.source)
    if (disposed) return URL.revokeObjectURL(url)
    sourceUrl.value = url
    await nextTick()
    if (!original.value || !stage.value) return
    cropper = new Cropper(original.value, { container: stage.value })
    const image = cropper.getCropperImage()!
    const surface = cropper.getCropperCanvas()!
    const selection = cropper.getCropperSelection()!
    const { naturalWidth, naturalHeight } = await image.$ready()
    if (disposed) return
    image.$center('contain')
    const scale = Math.min(surface.clientWidth / naturalWidth, surface.clientHeight / naturalHeight)
    const width = naturalWidth * scale
    const height = naturalHeight * scale
    selection.precise = true
    selection.$change((surface.clientWidth - width) / 2, (surface.clientHeight - height) / 2, width, height)
    ready.value = true
  } catch (failure) {
    error.value = errorText(failure)
  }
})

onUnmounted(() => {
  disposed = true
  cropper?.destroy()
  if (sourceUrl.value) URL.revokeObjectURL(sourceUrl.value)
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
})

function clearPreview() {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = ''
  preview = undefined
}

async function showPreview() {
  const selection = cropper?.getCropperSelection()
  const image = cropper?.getCropperImage()
  if (!selection || !image || busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (Math.min(selection.width, selection.height) < 3) throw new Error('裁剪区域太小，请拉大选框。')
    const [a, b] = image.$getTransform()
    const ratio = Math.min(1 / Math.hypot(a, b), maxImageEdge / Math.max(selection.width, selection.height))
    const canvas = await selection.$toCanvas({
      width: Math.max(1, Math.round(selection.width * ratio)),
      height: Math.max(1, Math.round(selection.height * ratio)),
      beforeDraw(context, canvas) {
        context.fillStyle = '#fff'
        context.fillRect(0, 0, canvas.width, canvas.height)
      },
    })
    for (const quality of [0.93, 0.82, 0.68, 0.5]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (disposed) return
      if (!blob || blob.size > maxImageBytes) continue
      preview = blob
      previewUrl.value = URL.createObjectURL(blob)
      return
    }
    throw new Error('裁剪后图片超过 5 MiB，请缩小选框后再试。')
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <dialog ref="dialog" class="crop-dialog" aria-labelledby="crop-title" @cancel.prevent="emit('cancel')">
    <div class="row between">
      <h2 id="crop-title">{{ previewUrl ? '裁剪预览' : '裁剪图片' }}</h2>
      <button class="button quiet" type="button" @click="emit('cancel')">取消</button>
    </div>
    <p v-if="!previewUrl" class="muted small">拖动选框或边角，保留需要的部分。</p>
    <div v-show="!previewUrl" ref="stage" class="crop-stage">
      <img v-if="sourceUrl" ref="original" :src="sourceUrl" alt="待裁剪图片" />
    </div>
    <img v-if="previewUrl" class="crop-preview" :src="previewUrl" alt="裁剪结果" />
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div class="row end dialog-actions">
      <template v-if="previewUrl">
        <button class="button secondary" type="button" @click="clearPreview">返回裁剪</button>
        <button class="button primary" type="button" @click="preview && emit('apply', preview)">使用这张图</button>
      </template>
      <button v-else class="button primary" type="button" :disabled="!ready || busy" @click="showPreview">{{ busy ? '处理中…' : '预览裁剪' }}</button>
    </div>
  </dialog>
</template>
