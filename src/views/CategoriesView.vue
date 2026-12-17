<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import CategoryPicker from '../components/CategoryPicker.vue'
import { categoryTrail, changeCategory, listCategories } from '../lib/categories.ts'
import type { Category } from '../lib/categories.ts'
import { errorText } from '../lib/questions.ts'

const categories = ref<Category[]>([])
const target = ref<string | null>(null)
const parent = ref<string | null>(null)
const label = ref('')
const busy = ref(true)
const ready = ref(false)
const error = ref('')
const notice = ref('')
const parentOptions = computed(() => categories.value.filter((item) =>
  !categoryTrail(categories.value, item.id).some((ancestor) => ancestor.id === target.value)))

function edit(item?: Category) {
  target.value = item?.id ?? null
  parent.value = item?.parent_id ?? null
  label.value = item?.name ?? ''
  notice.value = ''
  error.value = ''
}

async function refresh() {
  busy.value = true
  error.value = ''
  try {
    categories.value = await listCategories()
    ready.value = true
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}

async function submit(remove = false) {
  if (busy.value || (!remove && !label.value.trim()) || (remove && !window.confirm(`删除分类「${label.value}」？只能删除没有题目和子分类的分类。`))) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await changeCategory(target.value, parent.value, label.value.trim(), remove)
    edit()
    notice.value = remove ? '分类已删除。' : '分类已保存。'
    await refresh()
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}

onMounted(refresh)
</script>

<template>
  <section>
    <RouterLink class="back-link" :to="{ name: 'questions' }">← 全部错题</RouterLink>
    <div class="page-heading row between wrap">
      <h1>管理分类</h1>
      <button class="button quiet" type="button" :disabled="busy" @click="refresh">刷新</button>
    </div>
    <div class="form-stack">
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="notice" class="notice" role="status">{{ notice }}</p>
      <p v-if="!ready && busy" role="status">正在加载分类…</p>
      <div v-if="ready" class="panel form-stack">
        <h2>已有分类</h2>
        <p v-if="!categories.length" class="muted">最多支持四级分类，可以先创建一个一级分类。</p>
        <ul v-else class="category-tree category-manage">
          <li v-for="item in categories" :key="item.id">
            <button class="button quiet" type="button" :disabled="busy" :aria-pressed="target === item.id" @click="edit(item)">
              {{ categoryTrail(categories, item.id).map(category => category.name).join(' › ') }}
            </button>
          </li>
        </ul>
      </div>
      <form v-if="ready" @submit.prevent="submit()">
        <fieldset class="panel form-stack" :disabled="busy">
          <legend class="visually-hidden">分类表单</legend>
          <div class="row between wrap">
            <h2>{{ target ? '修改分类' : '新建分类' }}</h2>
            <button v-if="target" class="button quiet" type="button" @click="edit()">新建分类</button>
          </div>
          <label>分类名称<input v-model="label" maxlength="60" required /></label>
          <div class="form-stack">
            <strong>上级分类</strong>
            <CategoryPicker v-model="parent" :categories="parentOptions" :max-depth="3" empty="无上级（一级分类）" />
          </div>
          <div class="row end wrap">
            <button v-if="target" class="button quiet danger" type="button" @click="submit(true)">删除分类</button>
            <button class="button primary" type="submit">保存分类</button>
          </div>
        </fieldset>
      </form>
    </div>
  </section>
</template>
