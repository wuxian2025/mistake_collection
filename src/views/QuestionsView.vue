<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import QuestionImage from '../components/QuestionImage.vue'
import { errorText, listQuestions, pageSize } from '../lib/questions.ts'
import { questionTitle } from '../lib/questionModel.ts'
import type { QuestionCard } from '../lib/questionModel.ts'

const input = ref('')
const term = ref('')
const cards = ref<QuestionCard[]>([])
const busy = ref(false)
const more = ref(false)
const error = ref('')
let request = 0
let offset = 0
const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' })

async function load(append = false) {
  const current = ++request
  const from = append ? offset : 0
  busy.value = true
  error.value = ''
  if (!append) {
    cards.value = []
    more.value = false
  }
  try {
    const page = await listQuestions(term.value, from)
    if (current !== request) return
    const existing = new Set(cards.value.map((card) => card.id))
    cards.value = append ? [...cards.value, ...page.cards.filter((card) => !existing.has(card.id))] : page.cards
    more.value = page.more
    offset = from + pageSize
  } catch (failure) {
    if (current === request) error.value = errorText(failure)
  } finally {
    if (current === request) busy.value = false
  }
}

function search() {
  term.value = input.value.trim()
  void load()
}
onMounted(() => void load())
onUnmounted(() => { request++ })
</script>

<template>
  <section>
    <div class="page-heading row between">
      <div><h1>我的错题</h1></div>
      <RouterLink class="button primary" :to="{ name: 'new' }"><span aria-hidden="true">＋</span> 录入错题</RouterLink>
    </div>
    <form class="search" role="search" @submit.prevent="search">
      <input v-model="input" type="search" placeholder="搜索标题或题干" aria-label="搜索标题或题干" />
      <button class="button secondary" type="submit">搜索</button>
      <button class="button quiet" type="button" :disabled="busy" @click="load()">刷新</button>
    </form>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-if="busy && !cards.length" role="status" class="panel empty">正在加载错题…</p>
    <div v-else-if="!busy && !error && !cards.length" class="panel empty">
      <h2>{{ term ? '没有找到匹配的题目' : '还没有错题' }}</h2>
      <p class="muted">{{ term ? '换个关键词再试试。' : '可以先上传一张题图，也可以直接输入题干。' }}</p>
    </div>
    <ul v-if="cards.length" class="question-list">
      <li v-for="card in cards" :key="card.id">
        <RouterLink class="question-card" :to="{ name: 'question', params: { id: card.id } }">
          <QuestionImage v-if="card.question_image_path" :path="card.question_image_path" label="题图缩略图" thumbnail />
          <div class="card-copy">
            <h2>{{ questionTitle(card.title, card.preview) }}</h2>
            <p v-if="card.preview && card.title.trim()" class="muted">{{ card.preview }}</p>
            <time :datetime="card.created_at" class="small muted">{{ date.format(new Date(card.created_at)) }}</time>
          </div>
          <span class="badge" :class="{ complete: card.has_answer }">{{ card.has_answer ? '已补答案' : '待补答案' }}</span>
        </RouterLink>
      </li>
    </ul>
    <button v-if="more" type="button" class="button secondary load-more" :disabled="busy" @click="load(true)">{{ busy ? '加载中…' : '加载更多' }}</button>
  </section>
</template>
