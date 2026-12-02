<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import ImageCropper from './ImageCropper.vue'
import QuestionImage from './QuestionImage.vue'
import { errorText } from '../lib/questions.ts'
import { imageAccept, mediaBlob, onAndroid, selectNativeImage } from '../lib/questionImages.ts'
import type { CameraTarget } from '../lib/questionImages.ts'

const props = defineProps<{ label: string; path: string | null; image?: Blob; restored?: Blob; target: CameraTarget; disabled: boolean }>()
const emit = defineEmits<{ update: [Blob]; remove: []; consumed: [] }>()
const source = ref<Blob>()
const preview = ref('')
const busy = ref(false)
const error = ref('')
let disposed = false
onUnmounted(() => { disposed = true })

watch(() => props.image, (image, _, onCleanup) => {
  const url = image ? URL.createObjectURL(image) : ''
  preview.value = url
  if (url) onCleanup(() => URL.revokeObjectURL(url))
}, { immediate: true })
watch(() => props.restored, (image) => {
  if (!image) return
  source.value = image
  emit('consumed')
}, { immediate: true })

function chooseFile(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) openCrop(file)
}
function openCrop(image: Blob) {
  if (props.disabled || source.value) return
  error.value = ''
  source.value = image
}
async function pick(mode: 'camera' | 'gallery') {
  busy.value = true
  error.value = ''
  try {
    const media = await selectNativeImage(mode, props.target)
    if (media) {
      const image = await mediaBlob(media)
      if (!disposed) openCrop(image)
    }
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}
function paste(event: ClipboardEvent) {
  const image = Array.from(event.clipboardData?.items ?? []).find((item) => item.type.startsWith('image/'))?.getAsFile()
  if (!image) return
  event.preventDefault()
  openCrop(image)
}
</script>

<template>
  <div class="attachment" @paste="paste">
    <img v-if="preview" :src="preview" :alt="label" class="attachment-preview" />
    <QuestionImage v-else-if="path" :path="path" :label="label" />
    <div class="row wrap">
      <template v-if="onAndroid">
        <button class="button secondary" type="button" :disabled="disabled || busy" @click="pick('camera')">拍摄{{ label }}</button>
        <button class="button secondary" type="button" :disabled="disabled || busy" @click="pick('gallery')">从相册选{{ label }}</button>
      </template>
      <template v-else>
        <label class="button secondary file-button" :class="{ 'is-disabled': disabled }">
          上传{{ label }}<input :aria-label="`上传${label}`" type="file" :accept="imageAccept" :disabled="disabled" @change="chooseFile" />
        </label>
        <slot name="paste" />
      </template>
      <button v-if="image || path" class="button quiet" type="button" :disabled="disabled || busy" @click="emit('remove')">移除{{ label }}</button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <ImageCropper v-if="source" :source="source" @cancel="source = undefined" @apply="(blob) => { emit('update', blob); source = undefined }" />
  </div>
</template>
