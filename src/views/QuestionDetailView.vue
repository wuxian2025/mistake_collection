<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import QuestionImage from '../components/QuestionImage.vue'
import { deleteQuestion, errorText, getQuestion } from '../lib/questions.ts'
import { questionTitle } from '../lib/questionModel.ts'
import type { Question } from '../lib/questionModel.ts'

const route = useRoute()
const router = useRouter()
const id = String(route.params.id)
const question = ref<Question | null>(null)
const busy = ref(true)
const deleting = ref(false)
const error = ref('')
const confirmation = ref<HTMLDialogElement>()
const hasAnswer = computed(() => Boolean(question.value?.answer_text.trim() || question.value?.answer_image_path))
const fields = computed(() => question.value ? [
  { name: '参考答案', ai: question.value.answer_ai, text: question.value.answer_text, path: question.value.answer_image_path, label: '答案图' },
  { name: '解题解析', ai: question.value.explanation_ai, text: question.value.explanation_text, path: question.value.explanation_image_path, label: '解析图' },
  { name: '我的错答', text: question.value.wrong_answer },
  { name: '错因', text: question.value.mistake_reason },
] : [])

async function load() {
  busy.value = true
  error.value = ''
  try {
    question.value = await getQuestion(id)
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}
async function remove() {
  if (!question.value || deleting.value) return
  deleting.value = true
  error.value = ''
  try {
    await deleteQuestion(question.value)
    await router.replace({ name: 'questions' })
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    deleting.value = false
    confirmation.value?.close()
  }
}
onMounted(load)
</script>

<template>
  <section>
    <RouterLink class="back-link" :to="{ name: 'questions' }">← 全部错题</RouterLink>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="busy" class="panel empty" role="status">正在加载错题…</p>
    <template v-else-if="question">
      <div class="page-heading row between wrap">
        <div class="heading-copy"><span class="badge" :class="{ complete: hasAnswer }">{{ hasAnswer ? '已补答案' : '待补答案' }}</span><h1>{{ questionTitle(question.title, question.body) }}</h1></div>
        <div class="row">
          <button class="button quiet" type="button" @click="load">刷新</button>
          <RouterLink class="button primary" :to="{ name: 'edit', params: { id } }">编辑</RouterLink>
        </div>
      </div>
      <div class="panel detail-stack">
        <section>
          <h2>题目</h2>
          <p v-if="question.body" class="multiline">{{ question.body }}</p>
          <QuestionImage v-if="question.question_image_path" :path="question.question_image_path" label="题图" />
          <p v-if="question.source" class="muted small">来源 · {{ question.source }}</p>
        </section>
        <section v-for="field in fields" :key="field.name">
          <h2>{{ field.name }} <span v-if="field.ai" class="badge complete">AI 辅助</span></h2>
          <p v-if="field.text" class="multiline">{{ field.text }}</p>
          <QuestionImage v-if="field.path && field.label" :path="field.path" :label="field.label" />
          <p v-if="!field.text && !field.path" class="muted">尚未填写</p>
        </section>
      </div>
      <div class="row end dialog-actions"><button class="button danger quiet" type="button" @click="confirmation?.showModal()">删除错题</button></div>
    </template>
    <div v-else class="panel empty">
      <p>{{ error ? '无法加载这道错题。' : '这道错题已删除或不可查看。' }}</p>
      <button class="button secondary" type="button" @click="load">刷新</button>
    </div>
    <dialog ref="confirmation" aria-labelledby="delete-title" @cancel.prevent="!deleting && confirmation?.close()">
      <h2 id="delete-title">删除这道错题？</h2>
      <p class="muted">该题目及其图片会从错题本中移除。</p>
      <div class="row end dialog-actions">
        <button class="button secondary" type="button" :disabled="deleting" @click="confirmation?.close()">取消</button>
        <button class="button destructive" type="button" :disabled="deleting" @click="remove">{{ deleting ? '删除中…' : '确认删除' }}</button>
      </div>
    </dialog>
  </section>
</template>
