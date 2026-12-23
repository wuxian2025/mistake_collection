<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import AiDraftPanel from '../components/AiDraftPanel.vue'
import CategoryPicker from '../components/CategoryPicker.vue'
import ImageInput from '../components/ImageInput.vue'
import { session } from '../lib/auth.ts'
import { categoryTrail, listCategories } from '../lib/categories.ts'
import type { Category } from '../lib/categories.ts'
import { imageColumn, parseTags, questionFields } from '../lib/questionModel.ts'
import type { ImageSlot, Question } from '../lib/questionModel.ts'
import { mediaBlob, onAndroid, restoredImage } from '../lib/questionImages.ts'
import { errorText, getQuestion, listQuestionTags, MissingCategory, prepareWrite, saveQuestion, StaleQuestion, UnconfirmedSave } from '../lib/questions.ts'
import { uuid } from '../lib/uuid.ts'
import type { NewImages, QuestionWrite } from '../lib/questions.ts'

const route = useRoute()
const router = useRouter()
const editing = route.name === 'edit'
const id = editing ? String(route.params.id) : uuid()
const owner = session.value!.user.id
const path = route.path
const base = shallowRef<Question | null>(null)
const fields = reactive(questionFields())
const categories = ref<Category[]>([])
const categoriesReady = ref(false)
const categoryError = ref('')
const tagsInput = ref('')
const existingTags = ref<string[]>([])
const tagSuggestions = computed(() => {
  const parts = tagsInput.value.split(/[,，、]/)
  const query = (parts.pop() ?? '').trim().toLocaleLowerCase()
  const selected = new Set(parseTags(tagsInput.value))
  if (selected.size >= 20) return []
  return existingTags.value.filter((tag) => !selected.has(tag) && tag.toLocaleLowerCase().includes(query)).slice(0, 8)
})
const images = reactive<NewImages>({})
const pendingWrite = shallowRef<QuestionWrite>()
const restored = shallowRef<{ slot: ImageSlot; image: Blob }>()
const loading = ref(editing)
const missing = ref(false)
const saving = ref(false)
const generating = ref(false)
const saved = ref(false)
const error = ref('')
const loadError = ref('')
const stale = ref(false)
const comparison = shallowRef<Question | null>()
const questionChanged = computed(() => fields.body !== base.value?.body || fields.question_image_path !== base.value?.question_image_path || !!images.question)
const filling = computed(() => !editing && generating.value)
const locked = computed(() => saving.value || !!pendingWrite.value || filling.value)
const dirty = computed(() => Object.keys(images).length > 0 ||
  tagsInput.value !== (base.value?.tags ?? []).join('，') || JSON.stringify(fields) !== JSON.stringify(questionFields(base.value ?? undefined)))

async function loadExistingTags() {
  try { existingTags.value = await listQuestionTags() } catch { /* Existing tags are an optional convenience. */ }
}

function selectTag(tag: string) {
  const parts = tagsInput.value.split(/[,，、]/)
  parts.pop()
  tagsInput.value = [...parts.map((part) => part.trim()).filter(Boolean), tag, ''].join('，')
}

async function loadCategories() {
  categoryError.value = ''
  try {
    categories.value = await listCategories()
    categoriesReady.value = true
  } catch (failure) {
    categoryError.value = errorText(failure)
  }
}

async function load() {
  if (!editing) return
  loading.value = true
  loadError.value = ''
  try {
    base.value = await getQuestion(id)
    missing.value = !base.value
    if (base.value) {
      Object.assign(fields, questionFields(base.value))
      tagsInput.value = fields.tags.join('，')
    }
  } catch (failure) {
    loadError.value = errorText(failure)
  } finally {
    loading.value = false
  }
}

watch(restoredImage, async (result) => {
  if (!result || result.target.route !== path || result.target.owner !== owner) return
  restoredImage.value = undefined
  try {
    restored.value = { slot: result.target.slot, image: await mediaBlob(result.media) }
  } catch (failure) {
    error.value = errorText(failure)
  }
}, { immediate: true })

function removeImage(slot: ImageSlot) {
  delete images[slot]
  fields[imageColumn(slot)] = null
}
function pasteImage(event: ClipboardEvent) {
  if (event.defaultPrevented || locked.value) return
  const item = Array.from(event.clipboardData?.items ?? []).find((item) => item.type.startsWith('image/'))
  const image = item?.getAsFile()
  if (!image) return
  event.preventDefault()
  const target = event.target
  const focusedSlot = target instanceof HTMLTextAreaElement ? target.dataset.pasteImageSlot : undefined
  const slot: ImageSlot = focusedSlot === 'answer' || focusedSlot === 'explanation' ? focusedSlot : 'question'
  restored.value = { slot, image }
}

async function save() {
  if (saving.value || filling.value || stale.value || saved.value) return
  if (!fields.body.trim() && !fields.question_image_path && !images.question) {
    error.value = '请填写文字题干，或添加一张题图。'
    return
  }
  fields.tags = parseTags(tagsInput.value)
  if (fields.tags.length > 20) {
    error.value = '每题最多可添加 20 个标签。'
    return
  }
  if (!pendingWrite.value && categoriesReady.value && fields.category_id && !categoryTrail(categories.value, fields.category_id).length) {
    error.value = errorText(new MissingCategory())
    return
  }
  saving.value = true
  error.value = ''
  try {
    const write = pendingWrite.value ?? await prepareWrite(owner, id, base.value, fields, images)
    pendingWrite.value = write
    await saveQuestion(write)
    pendingWrite.value = undefined
    saved.value = true
    await router.replace({ name: 'question', params: { id } })
  } catch (failure) {
    if (!(failure instanceof UnconfirmedSave)) pendingWrite.value = undefined
    if (failure instanceof MissingCategory) await loadCategories()
    stale.value = failure instanceof StaleQuestion
    error.value = errorText(failure)
  } finally {
    saving.value = false
  }
}

async function showComparison() {
  try {
    comparison.value = await getQuestion(id)
  } catch (failure) {
    error.value = errorText(failure)
  }
}

function beforeUnload(event: BeforeUnloadEvent) {
  if (saved.value || (!dirty.value && !pendingWrite.value)) return
  event.preventDefault()
  event.returnValue = true
}
onBeforeRouteLeave(() => {
  if (saved.value || !session.value || (!dirty.value && !pendingWrite.value && !saving.value)) return true
  if (saving.value) return false
  return window.confirm('离开编辑页？当前未保存的内容会丢失。')
})
onMounted(() => {
  void load()
  void loadCategories()
  void loadExistingTags()
  window.addEventListener('beforeunload', beforeUnload)
})
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))

function adoptDraft(part: Partial<{ answer: string; explanation: string }>) {
  if (part.answer !== undefined) { fields.answer_text = part.answer; fields.answer_ai = true }
  if (part.explanation !== undefined) { fields.explanation_text = part.explanation; fields.explanation_ai = true }
}

type TextEditorField = 'answer_text' | 'explanation_text'
const solutionFields: { text: TextEditorField; name: string; slot: 'answer' | 'explanation'; label: string }[] = [
  { text: 'answer_text', name: '参考答案', slot: 'answer', label: '答案图' },
  { text: 'explanation_text', name: '解题解析', slot: 'explanation', label: '解析图' },
]
</script>

<template>
  <section>
    <RouterLink class="back-link" :to="editing ? { name: 'question', params: { id } } : { name: 'questions' }">
      ← {{ editing ? '错题详情' : '全部错题' }}
    </RouterLink>
    <div class="page-heading"><h1>{{ editing ? '编辑错题' : '录入错题' }}</h1></div>
    <p v-if="loading" class="panel empty" role="status">正在读取错题…</p>
    <div v-else-if="missing || loadError" class="panel empty">
      <p :class="{ error: loadError }">{{ loadError || '这道错题已删除或不可查看。' }}</p>
      <button v-if="loadError" class="button secondary" type="button" @click="load">重试</button>
    </div>
    <form v-else class="form-stack" @submit.prevent="save" @paste="pasteImage">
      <fieldset class="panel form-stack" :disabled="locked">
        <legend class="visually-hidden">题目</legend>
        <h2>题目</h2>
        <label>标题 <span class="muted small">选填</span><input v-model="fields.title" placeholder="给这道题一个好找的名字" /></label>
        <label>文字题干<textarea v-model="fields.body" rows="4" placeholder="输入题干，或者直接添加题图" /></label>
        <ImageInput label="题图" :path="fields.question_image_path" :image="images.question"
          :restored="restored?.slot === 'question' ? restored.image : undefined" :target="{ route: path, owner, slot: 'question' }" :disabled="locked"
          @update="(blob) => images.question = blob" @remove="removeImage('question')" @consumed="restored = undefined">
          <template #paste><span v-if="!onAndroid" class="muted small">也可在页面内粘贴截图</span></template>
        </ImageInput>
        <label>来源 <span class="muted small">选填</span><input v-model="fields.source" placeholder="如教材、试卷或页码" /></label>
      </fieldset>
      <fieldset class="panel form-stack" :disabled="locked">
        <legend class="visually-hidden">整理错题</legend>
        <h2>分类与标签</h2>
        <CategoryPicker v-if="categoriesReady" v-model="fields.category_id" :categories="categories" />
        <div v-if="categoryError" class="row wrap">
          <p class="error" role="alert">{{ categoryError }}</p>
          <button class="button secondary" type="button" @click="loadCategories">重试加载分类</button>
        </div>
        <label>标签 <span class="muted small">用逗号分隔，最多 20 个</span>
          <input v-model="tagsInput" placeholder="如：易错、期末复习" />
        </label>
        <div v-if="tagSuggestions.length" class="row wrap tag-suggestions" aria-label="已有标签，可点击添加">
          <span class="muted small">已有标签：</span>
          <button v-for="tag in tagSuggestions" :key="tag" class="button quiet tag-option" type="button" @click="selectTag(tag)">#{{ tag }}</button>
        </div>
        <label>我的笔记<textarea v-model="fields.note" rows="4" placeholder="记录知识点、另一种解法，或下次要检查的步骤" /></label>
      </fieldset>
      <AiDraftPanel v-model:busy="generating" :saved="base ?? undefined" :body="fields.body" :image="images.question"
        :changed="editing && questionChanged" :disabled="locked || stale" :answer="fields.answer_text" :explanation="fields.explanation_text" @adopt="adoptDraft" />
      <fieldset v-for="item in solutionFields" :key="item.slot" class="panel form-stack" :disabled="locked">
        <legend class="visually-hidden">{{ item.name }}</legend>
        <h2>{{ item.name }} <span v-if="fields[`${item.slot}_ai`]" class="badge complete">AI 辅助</span></h2>
        <textarea v-model="fields[item.text]" rows="3" :aria-label="item.name" :data-paste-image-slot="item.slot" @input="!($event.target as HTMLTextAreaElement).value.trim() && (fields[`${item.slot}_ai`] = false)" />
        <ImageInput :label="item.label" :path="fields[imageColumn(item.slot)]" :image="images[item.slot]"
          :restored="restored?.slot === item.slot ? restored.image : undefined" :target="{ route: path, owner, slot: item.slot }" :disabled="locked"
          @update="(blob) => images[item.slot] = blob" @remove="removeImage(item.slot)" @consumed="restored = undefined" />
      </fieldset>
      <fieldset class="panel form-stack" :disabled="locked">
        <legend class="visually-hidden">错答与错因</legend>
        <label>我的错答<textarea v-model="fields.wrong_answer" rows="2" /></label>
        <label>错因<textarea v-model="fields.mistake_reason" rows="2" /></label>
      </fieldset>
      <div class="editor-actions">
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <div v-if="stale" class="form-stack">
          <button class="button secondary" type="button" @click="showComparison">查看服务器版本</button>
          <div v-if="comparison !== undefined" class="notice">
            <template v-if="comparison">
              <strong>服务器版本 {{ comparison.revision }}</strong>
              <p class="multiline">{{ comparison.title }}<br />{{ comparison.body }}</p>
              <p class="multiline">参考答案：{{ comparison.answer_text || '未填文字' }}</p>
              <p class="multiline">解题解析：{{ comparison.explanation_text || '未填文字' }}</p>
              <p class="multiline">我的笔记：{{ comparison.note || '未填写' }}</p>
            </template>
            <span v-else>服务器上已找不到这道题。</span>
          </div>
        </div>
        <div class="row end">
          <button class="button primary" type="submit" :disabled="saving || filling || stale || saved">
            {{ saving ? '正在保存…' : pendingWrite ? '确认保存结果' : '保存错题' }}
          </button>
        </div>
      </div>
    </form>
  </section>
</template>
