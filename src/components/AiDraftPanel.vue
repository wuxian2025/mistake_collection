<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { aiApi, aiReachable, AiRequestError } from '../lib/ai.ts'
import { errorText } from '../lib/questions.ts'

const props = defineProps<{ id: string; revision: number; changed: boolean; disabled: boolean; hasBody: boolean; answer: string; explanation: string }>()
const emit = defineEmits<{ adopt: [Partial<{ answer: string; explanation: string }>] }>()
const busy = ref(false)
const error = ref('')
const insufficient = ref('')
const imageUnsupported = ref(false)
const draft = ref<{ answer: string; explanation: string; pitfalls: string }>()
const mayGenerate = computed(() => !props.disabled && !props.changed && !busy.value && aiReachable)
watch(() => props.changed, (changed) => {
  if (changed && !busy.value && draft.value) { draft.value = undefined; error.value = '题干已更改。请保存后重新生成。' }
})

async function generate(textOnly = false) {
  if (!mayGenerate.value) return
  if (textOnly && !window.confirm('确认文字题干包含完整条件？本次不会发送题图。')) return
  busy.value = true
  error.value = ''
  insufficient.value = ''
  imageUnsupported.value = false
  try {
    const { draft: result } = await aiApi.generate(props.id, props.revision, textOnly)
    if (props.changed) { error.value = '题干已更改。请保存后重新生成。'; return }
    if (result.status === 'insufficient') insufficient.value = result.message
    else draft.value = result
  } catch (failure) {
    imageUnsupported.value = failure instanceof AiRequestError && failure.code === 'image_unsupported'
    error.value = errorText(failure)
  } finally { busy.value = false }
}

function adopt(kind: 'answer' | 'explanation' | 'both') {
  if (!draft.value || props.disabled) return
  const answer = kind !== 'explanation' ? draft.value.answer.trim() : undefined
  const explanation = kind !== 'answer' ? draft.value.explanation.trim() : undefined
  if (answer === '' || explanation === '') return
  const replace = [answer && props.answer.trim() ? '参考答案' : '', explanation && props.explanation.trim() ? '解题解析' : ''].filter(Boolean)
  if (replace.length && !window.confirm(`用草稿替换${replace.join('和')}的文字？已有图片会保留。`)) return
  emit('adopt', { answer, explanation })
  draft.value = undefined
}
</script>

<template>
  <section class="panel form-stack" aria-label="AI 答案解析">
    <div class="row wrap between">
      <h2>AI 答案解析</h2>
      <RouterLink :to="{ name: 'ai-settings' }">AI 设置</RouterLink>
    </div>
    <p v-if="changed" class="muted small">文字题干或题图有改动，请保存后重新打开编辑页再生成。</p>
    <p v-else-if="!aiReachable" class="muted small">当前 Android 版本尚未配置 AI 接口。</p>
    <p v-else class="muted small">生成时会向默认提供商发送已保存的题干和题图，不发送已有答案、错因或笔记。</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="insufficient" class="notice" role="status">题目条件不足：{{ insufficient }} 请补拍或补写题干后重试。</p>
    <div v-if="!draft" class="row wrap">
      <button class="button secondary" type="button" :disabled="!mayGenerate" @click="generate()">{{ busy ? '生成中…' : '生成 AI 草稿' }}</button>
      <button v-if="imageUnsupported && hasBody" class="button secondary" type="button" :disabled="!mayGenerate" @click="generate(true)">仅用文字生成</button>
    </div>
    <template v-else>
      <p class="notice">AI 生成 · 待核对。采用内容后还需保存错题，才会同步。</p>
      <label>AI 参考答案草稿<textarea v-model="draft.answer" rows="3" /></label>
      <label>AI 解题解析草稿<textarea v-model="draft.explanation" rows="5" /></label>
      <p v-if="draft.pitfalls" class="multiline muted">易错点：{{ draft.pitfalls }}</p>
      <div class="row wrap">
        <button class="button secondary" type="button" :disabled="disabled || !draft.answer.trim()" @click="adopt('answer')">仅采用答案</button>
        <button class="button secondary" type="button" :disabled="disabled || !draft.explanation.trim()" @click="adopt('explanation')">仅采用解析</button>
        <button class="button primary" type="button" :disabled="disabled || !draft.answer.trim() || !draft.explanation.trim()" @click="adopt('both')">全部采用</button>
        <button class="button quiet" type="button" @click="draft = undefined">丢弃</button>
      </div>
    </template>
  </section>
</template>
