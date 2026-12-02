<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import QuestionImage from '../components/QuestionImage.vue'
import QuestionSolution from '../components/QuestionSolution.vue'
import { categoryTrail, listCategories } from '../lib/categories.ts'
import type { Category } from '../lib/categories.ts'
import { deleteQuestion, errorText, getQuestion } from '../lib/questions.ts'
import { questionStatus, questionTitle, statusLabels } from '../lib/questionModel.ts'
import type { Question } from '../lib/questionModel.ts'

const route = useRoute()
const router = useRouter()
const id = String(route.params.id)
const question = ref<Question | null>(null)
const busy = ref(true)
const deleting = ref(false)
const error = ref('')
const confirmation = ref<HTMLDialogElement>()
const categories = ref<Category[]>([])
const categoryError = ref(false)
const categoryPath = computed(() => categoryTrail(categories.value, question.value?.category_id ?? null).map((item) => item.name).join(' › '))
const status = computed(() => question.value ? questionStatus(question.value) : 'missing')

async function loadCategories() {
  categoryError.value = false
  try {
    categories.value = await listCategories()
  } catch {
    categoryError.value = true
  }
}

async function load() {
  busy.value = true
  error.value = ''
  try {
    question.value = await getQuestion(id)
    if (question.value?.category_id) await loadCategories()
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
        <div class="heading-copy">
          <span class="badge" :class="{ complete: status !== 'missing' }">{{ statusLabels[status] }}</span>
          <h1>{{ questionTitle(question.title, question.body) }}</h1>
          <p class="small muted multiline">{{ question.category_id ? categoryPath || '分类路径暂不可用' : '未分类' }}</p>
          <button v-if="categoryError" class="button quiet" type="button" @click="loadCategories">重试加载分类</button>
          <p v-if="question.tags.length" class="small muted multiline">{{ question.tags.map(tag => '#' + tag).join('　') }}</p>
          <p v-if="question.review_due_on" class="small muted">下次复习：{{ question.review_due_on }} · 连续答对 {{ question.review_streak }} 次</p>
        </div>
        <div class="row">
          <button class="button quiet" type="button" @click="load">刷新</button>
          <RouterLink v-if="status !== 'missing'" class="button primary" :to="{ name: 'practice', params: { id } }">重做</RouterLink>
          <RouterLink class="button secondary" :to="{ name: 'edit', params: { id } }">编辑</RouterLink>
        </div>
      </div>
      <div class="panel detail-stack">
        <section>
          <h2>题目</h2>
          <p v-if="question.body" class="multiline">{{ question.body }}</p>
          <QuestionImage v-if="question.question_image_path" :path="question.question_image_path" label="题图" />
          <p v-if="question.source" class="muted small">来源 · {{ question.source }}</p>
        </section>
        <QuestionSolution :question="question" />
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
