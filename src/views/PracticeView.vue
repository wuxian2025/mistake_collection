<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import QuestionImage from '../components/QuestionImage.vue'
import QuestionSolution from '../components/QuestionSolution.vue'
import { questionStatus } from '../lib/questionModel.ts'
import type { Question, QuestionPrompt, ReviewProgress } from '../lib/questionModel.ts'
import { errorText, getQuestion, getQuestionPrompt, rateQuestion, StaleQuestion } from '../lib/questions.ts'

const route = useRoute()
const id = String(route.params.id)
const fromToday = route.query.from === 'today'
const back = fromToday ? { name: 'today' } : { name: 'question', params: { id } }
const backLabel = fromToday ? '今日待复习' : '错题详情'
const prompt = ref<QuestionPrompt | null>(null)
const solution = ref<Question | null>(null)
const result = ref<ReviewProgress | null>(null)
const busy = ref(true)
const error = ref('')
const refreshRequired = ref(false)
const resultMessage = computed(() => {
  if (!result.value || !prompt.value) return ''
  const next = result.value
  const unchanged = next.review_due_on === prompt.value.review_due_on && next.review_streak === prompt.value.review_streak
  if (!next.review_due_on) return unchanged ? '已掌握，本次练习未调整进度。' : '已连续答对 4 次，标记为「已掌握」。'
  return `${unchanged ? '未到期，本次练习未调整计划。' : '复习进度已保存。'}下次复习：${next.review_due_on}。`
})

async function load() {
  busy.value = true
  error.value = ''
  refreshRequired.value = false
  prompt.value = null
  solution.value = null
  result.value = null
  try {
    prompt.value = await getQuestionPrompt(id)
  } catch (failure) {
    error.value = errorText(failure)
    refreshRequired.value = true
  } finally {
    busy.value = false
  }
}

async function reveal() {
  if (!prompt.value || busy.value || refreshRequired.value) return
  busy.value = true
  error.value = ''
  try {
    const current = await getQuestion(id, prompt.value.owner_id)
    if (current?.revision !== prompt.value.revision) throw new StaleQuestion()
    solution.value = current
  } catch (failure) {
    error.value = errorText(failure)
    refreshRequired.value = failure instanceof StaleQuestion
  } finally {
    busy.value = false
  }
}

async function rate(correct: boolean) {
  if (!prompt.value || !solution.value || busy.value || refreshRequired.value || result.value) return
  busy.value = true
  error.value = ''
  try {
    result.value = await rateQuestion(prompt.value, correct)
  } catch (failure) {
    error.value = failure instanceof StaleQuestion
      ? '这次评分没有提交：错题或复习进度已更新，请重新加载。'
      : `未能确认评分结果。请重新加载查看最新进度。${errorText(failure)}`
    refreshRequired.value = true
    solution.value = null
  } finally {
    busy.value = false
  }
}
onMounted(load)
</script>

<template>
  <section>
    <RouterLink class="back-link" :to="back">← {{ backLabel }}</RouterLink>
    <div class="page-heading"><h1>重做错题</h1></div>
    <div class="form-stack">
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button v-if="refreshRequired" class="button secondary" type="button" :disabled="busy" @click="load">重新加载错题</button>
      <p v-if="!prompt && busy" class="panel empty" role="status">正在加载题目…</p>
      <p v-else-if="!prompt && !error" class="panel empty">这道错题已删除或不可查看。</p>
      <template v-else-if="prompt">
        <p v-if="questionStatus(prompt) === 'missing'" class="panel empty">这道题还没有参考答案，补充答案后即可重做。</p>
        <article v-else class="panel detail-stack">
          <section>
            <h2>题目</h2>
            <p v-if="prompt.body.trim()" class="multiline">{{ prompt.body }}</p>
            <QuestionImage v-if="prompt.question_image_path" :path="prompt.question_image_path" label="题图" />
          </section>
          <QuestionSolution v-if="solution" :question="solution" />
        </article>
        <div v-if="result" class="form-stack">
          <p class="notice" role="status">{{ resultMessage }}</p>
          <div class="row end"><RouterLink class="button primary" :to="back">返回{{ backLabel }}</RouterLink></div>
        </div>
        <div v-else-if="solution" class="row end wrap">
          <button class="button secondary" type="button" :disabled="busy" @click="rate(false)">答错</button>
          <button class="button primary" type="button" :disabled="busy" @click="rate(true)">答对</button>
        </div>
        <div v-else-if="!refreshRequired && questionStatus(prompt) !== 'missing'" class="row end">
          <button class="button primary" type="button" :disabled="busy" @click="reveal">{{ busy ? '正在读取答案…' : '查看答案' }}</button>
        </div>
      </template>
    </div>
  </section>
</template>
