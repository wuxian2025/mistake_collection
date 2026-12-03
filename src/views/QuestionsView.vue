<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import CategoryTree from '../components/CategoryTree.vue'
import QuestionImage from '../components/QuestionImage.vue'
import { categoryTrail, listCategories } from '../lib/categories.ts'
import type { Category } from '../lib/categories.ts'
import { errorText, listQuestions, listQuestionTags, pageSize } from '../lib/questions.ts'
import { questionStatus, questionTitle, statusLabels } from '../lib/questionModel.ts'
import type { QuestionCard, QuestionStatus } from '../lib/questionModel.ts'

const today = useRoute().name === 'today'
const input = ref('')
const term = ref('')
const category = ref<string | null>('all')
const categoriesOpen = ref(false)
const tag = ref('')
const state = ref<QuestionStatus | ''>('')
const categories = ref<Category[]>([])
const tags = ref<string[]>([])
const cards = ref<QuestionCard[]>([])
const busy = ref(false)
const more = ref(false)
const error = ref('')
const filterError = ref('')
let request = 0
let catalogRequest = 0
let offset = 0
const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Shanghai' })
const hasFilter = computed(() => !!term.value || category.value !== 'all' || !!tag.value || !!state.value)
const categoryLabel = computed(() => category.value === 'all' ? '全部错题' : category.value === null ? '未分类' :
  categoryTrail(categories.value, category.value).map((item) => item.name).join(' › ') || '分类不存在')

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
    const page = await listQuestions({ term: term.value, category: category.value, tag: tag.value, state: state.value, today }, from)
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

async function refresh() {
  void load()
  if (today) return
  const current = ++catalogRequest
  filterError.value = ''
  try {
    const [latestCategories, latestTags] = await Promise.all([listCategories(), listQuestionTags()])
    if (current !== catalogRequest) return
    categories.value = latestCategories
    tags.value = latestTags
    if (category.value && category.value !== 'all' && !latestCategories.some((item) => item.id === category.value)) category.value = 'all'
    if (tag.value && !latestTags.includes(tag.value)) tag.value = ''
  } catch (failure) {
    if (current === catalogRequest) filterError.value = errorText(failure)
  }
}

function search() {
  term.value = input.value.trim()
  void load()
}
watch([category, tag, state], () => void load())
onMounted(refresh)
onUnmounted(() => { request++; catalogRequest++ })
</script>

<template>
  <section>
    <RouterLink v-if="today" class="back-link" :to="{ name: 'questions' }">← 全部错题</RouterLink>
    <div class="page-heading row between wrap">
      <div>
        <h1>{{ today ? '今日待复习' : '我的错题' }}</h1>
        <p v-if="today" class="muted">包含今天到期和之前未完成的题目，按北京时间计算。</p>
      </div>
      <div class="row wrap">
        <RouterLink v-if="!today" class="button secondary" :to="{ name: 'today' }">今日待复习</RouterLink>
        <RouterLink v-if="!today" class="button primary" :to="{ name: 'new' }"><span aria-hidden="true">＋</span> 录入错题</RouterLink>
        <button v-else class="button quiet" type="button" :disabled="busy" @click="refresh">刷新</button>
      </div>
    </div>
    <div :class="{ 'collection-layout': !today }">
      <aside v-if="!today" class="panel category-panel" aria-label="错题分类">
        <div class="category-heading">
          <h2 class="category-title">错题分类</h2>
          <button class="category-disclosure" type="button" :aria-expanded="categoriesOpen" aria-controls="collection-categories"
            @click="categoriesOpen = !categoriesOpen">
            <strong>分类</strong>
            <span :title="categoryLabel">{{ categoryLabel }}</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m7 10 5 5 5-5" />
            </svg>
          </button>
          <RouterLink class="category-manage-link" :to="{ name: 'categories' }" aria-label="管理分类">管理</RouterLink>
        </div>
        <nav id="collection-categories" class="category-content" :class="{ 'is-open': categoriesOpen }" aria-label="按分类筛选">
          <button class="category-choice" type="button" :aria-pressed="category === 'all'" @click="category = 'all'">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5" />
            </svg>
            <span>全部错题</span>
          </button>
          <button class="category-choice" type="button" :aria-pressed="category === null" @click="category = null">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 13l3-7h12l3 7v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zm0 0h5l1.5 3h5l1.5-3h5" />
            </svg>
            <span>未分类</span>
          </button>
          <div v-if="categories.length" class="category-branches">
            <CategoryTree :categories="categories" :selected="category" @select="category = $event" />
          </div>
        </nav>
        <p v-if="filterError" class="error small" role="alert">分类或标签加载失败：{{ filterError }}</p>
      </aside>
      <div class="collection-list">
        <template v-if="!today">
          <form class="search" role="search" @submit.prevent="search">
            <input v-model="input" type="search" placeholder="搜索标题或题干" aria-label="搜索标题或题干" />
            <button class="button secondary" type="submit">搜索</button>
            <button class="button quiet" type="button" :disabled="busy" @click="refresh">刷新</button>
          </form>
          <div class="row wrap list-filters">
            <label>标签 <select v-model="tag"><option value="">全部标签</option><option v-for="item in tags" :key="item">{{ item }}</option></select></label>
            <label>状态 <select v-model="state"><option value="">全部状态</option><option v-for="(label, value) in statusLabels" :key="value" :value="value">{{ label }}</option></select></label>
          </div>
        </template>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <p v-if="busy && !cards.length" role="status" class="panel empty">正在加载错题…</p>
        <div v-else-if="!busy && !error && !cards.length" class="panel empty">
          <h2>{{ today ? '今天没有到期的错题了' : hasFilter ? '没有找到匹配的题目' : '还没有错题' }}</h2>
          <p class="muted">{{ today ? '带参考答案的题目到期后会出现在这里。' : hasFilter ? '可以换个关键词或调整筛选条件。' : '可以先上传一张题图，也可以直接输入题干。' }}</p>
        </div>
        <ul v-if="cards.length" class="question-list">
          <li v-for="card in cards" :key="card.id">
            <RouterLink class="question-card" :to="{ name: today ? 'practice' : 'question', params: { id: card.id }, query: today ? { from: 'today' } : {} }">
              <QuestionImage v-if="card.question_image_path" :path="card.question_image_path" label="题图缩略图" thumbnail />
              <div class="card-copy">
                <h2>{{ questionTitle(card.title, card.preview) }}</h2>
                <p v-if="card.preview && card.title.trim()" class="muted">{{ card.preview }}</p>
                <p class="card-meta small muted">{{ card.category_path.join(' › ') || '未分类' }}</p>
                <p v-if="card.tags.length" class="card-meta small muted">{{ card.tags.map(item => '#' + item).join('　') }}</p>
                <time :datetime="card.created_at" class="small muted">{{ date.format(new Date(card.created_at)) }}</time>
              </div>
              <span class="badge" :class="{ complete: questionStatus(card) !== 'missing' }">{{ statusLabels[questionStatus(card)] }}</span>
            </RouterLink>
          </li>
        </ul>
        <button v-if="more" type="button" class="button secondary load-more" :disabled="busy" @click="load(true)">{{ busy ? '加载中…' : '加载更多' }}</button>
      </div>
    </div>
  </section>
</template>
