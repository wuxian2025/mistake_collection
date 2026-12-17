<script setup lang="ts">
import { computed } from 'vue'
import { categoryTrail } from '../lib/categories.ts'
import type { Category } from '../lib/categories.ts'

const props = withDefaults(defineProps<{
  categories: Category[]; empty?: string; maxDepth?: number
}>(), { empty: '未分类', maxDepth: 4 })
const selected = defineModel<string | null>({ required: true })
const levels = computed(() => {
  const trail = categoryTrail(props.categories, selected.value)
  return Array.from({ length: Math.min(trail.length + 1, props.maxDepth) }, (_, i) => {
    const parent = trail[i - 1]?.id ?? null
    return { parent, value: trail[i]?.id ?? (i === 0 && !trail.length ? selected.value : null), options: props.categories.filter((item) => item.parent_id === parent) }
  }).filter((level, index) => index === 0 || level.options.length > 0)
})
</script>

<template>
  <div class="category-picker">
    <label v-for="(level, index) in levels" :key="level.parent ?? 'root'">
      {{ ['一级分类', '二级分类', '三级分类', '四级分类'][index] }}
      <select :value="level.value ?? ''" @change="selected = ($event.target as HTMLSelectElement).value || level.parent">
        <option v-if="index === 0 && level.value && !level.options.some(item => item.id === level.value)" :value="level.value" disabled>原分类不可用</option>
        <option value="">{{ index === 0 ? empty : '停留在上一级' }}</option>
        <option v-for="item in level.options" :key="item.id" :value="item.id">{{ item.name }}</option>
      </select>
    </label>
  </div>
</template>
