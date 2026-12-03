<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { aiApi, aiReachable } from '../lib/ai.ts'
import type { AiProvider } from '../lib/aiTypes.ts'
import { errorText } from '../lib/questions.ts'

const props = defineProps<{
  saved?: { id: string; revision: number; question_image_path: string | null }; body: string; image?: Blob; changed: boolean
  disabled: boolean; answer: string; explanation: string
}>()
const emit = defineEmits<{ adopt: [Partial<{ answer: string; explanation: string }>] }>()
const busy = defineModel<boolean>('busy', { required: true })
const error = ref('')
const insufficient = ref<{ message: string; imageAttached?: boolean }>()
const providers = ref<AiProvider[]>([])
const selected = ref('')
const defaultProvider = computed(() => providers.value.find(item => item.isDefault))
const provider = computed(() => selected.value ? providers.value.find(item => item.id === selected.value) : defaultProvider.value)
const filled = ref(false)
const draft = ref<{ answer: string; explanation: string; pitfalls: string }>()
const hasBody = computed(() => !!props.body.trim())
const hasImage = computed(() => !!(props.image || props.saved?.question_image_path))
const hasQuestion = computed(() => hasBody.value || hasImage.value)
const mayGenerate = computed(() => hasQuestion.value && !props.disabled && !props.changed && !busy.value && aiReachable)
onMounted(async () => {
  if (!aiReachable) return
  try { providers.value = (await aiApi.list()).providers } catch { /* The generation request reports errors with the default configuration. */ }
})
watch(() => props.changed, (changed) => {
  if (changed) insufficient.value = undefined
  if (changed && !busy.value && draft.value) { draft.value = undefined; error.value = '题干已更改。请保存后重新生成。' }
})
watch([() => props.body, () => props.image], () => {
  if (props.saved) return
  filled.value = false
  error.value = ''
  insufficient.value = undefined
})

function confirmReplacement(answer: boolean, explanation: boolean) {
  const replace = [answer && props.answer.trim() ? '参考答案' : '', explanation && props.explanation.trim() ? '解题解析' : ''].filter(Boolean)
  return !replace.length || window.confirm(`用 AI 结果替换${replace.join('和')}的文字？已有图片会保留。`)
}

async function generate(textOnly = false) {
  if (!mayGenerate.value) return
  const { saved, body, image } = props
  const providerId = provider.value?.id
  if (textOnly && !window.confirm('确认文字题干包含完整条件？本次不会发送题图。')) return
  if (!saved && !confirmReplacement(true, true)) return
  busy.value = true
  error.value = ''
  insufficient.value = undefined
  filled.value = false
  try {
    const { draft: result, imageAttached } = saved
      ? await aiApi.generate(saved.id, saved.revision, textOnly, providerId)
      : await aiApi.generateUnsaved(body, textOnly ? undefined : image, providerId)
    if (props.changed) { error.value = '题干已更改。请保存后重新生成。'; return }
    if (!saved && (body !== props.body || image !== props.image)) { error.value = '题目已更改，请重新生成。'; return }
    if (result.status === 'insufficient') insufficient.value = { message: result.message, imageAttached }
    else if (saved) draft.value = result
    else {
      emit('adopt', { answer: result.answer, explanation: result.explanation })
      filled.value = true
    }
  } catch (failure) {
    error.value = errorText(failure)
  } finally { busy.value = false }
}

function adopt(kind: 'answer' | 'explanation' | 'both') {
  if (!draft.value || props.disabled) return
  const answer = kind !== 'explanation' ? draft.value.answer.trim() : undefined
  const explanation = kind !== 'answer' ? draft.value.explanation.trim() : undefined
  if (answer === '' || explanation === '') return
  if (!confirmReplacement(answer !== undefined, explanation !== undefined)) return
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
    <p v-else-if="!hasQuestion" class="muted small">请先填写题干或添加题图，无需保存即可生成。</p>
    <p v-else class="muted small">{{ hasImage ? '生成时会附上本题题图。' : '生成时使用文字题干。' }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="insufficient" class="notice" role="status">
      <span v-if="insufficient.imageAttached">本次请求已附上题图。</span>
      模型反馈：{{ insufficient.message }}
    </p>
    <p v-if="filled" class="notice" role="status">已填入参考答案和解题解析，可修改，核对后再保存错题。</p>
    <template v-if="!draft">
      <label v-if="providers.length">AI 提供商
        <select v-model="selected" :disabled="busy || disabled">
          <option value="">{{ defaultProvider?.name ?? '未设置' }}（默认）</option>
          <option v-for="item in providers.filter(item => !item.isDefault)" :key="item.id" :value="item.id">
            {{ item.name }} · {{ item.model }}{{ item.vision ? ' · 已启用读图' : '' }}
          </option>
        </select>
      </label>
      <p v-if="hasImage && provider && !provider.vision" class="notice">所选模型未启用读图。请选择读图模型<span v-if="hasBody">，或仅用完整的文字题干生成</span>。</p>
      <div class="row wrap">
        <button class="button secondary" type="button" :disabled="!mayGenerate || (hasImage && provider?.vision === false)" @click="generate()">{{ busy ? '生成中…' : saved ? '生成 AI 草稿' : '生成答案和解析' }}</button>
        <button v-if="hasImage && hasBody" class="button secondary" type="button" :disabled="!mayGenerate" @click="generate(true)">仅用文字生成</button>
      </div>
    </template>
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
