<script setup lang="ts">
import { computed, reactive } from 'vue'
import type { Category } from '../lib/categories.ts'

const props = withDefaults(defineProps<{ categories: Category[]; parent?: string | null; selected: string | null }>(), { parent: null })
const emit = defineEmits<{ select: [id: string] }>()
const children = computed(() => props.categories.filter((item) => item.parent_id === props.parent))
const parents = computed(() => new Set(props.categories.map(item => item.parent_id)))
const expanded = reactive(new Map<string, boolean>())
const isExpanded = (id: string) => expanded.get(id) ?? (props.parent === null)
</script>

<template>
  <ul v-if="children.length" class="category-tree">
    <li v-for="item in children" :key="item.id">
      <div class="category-row">
        <button class="category-choice" type="button" :aria-pressed="selected === item.id" @click="emit('select', item.id)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          </svg>
          <span>{{ item.name }}</span>
        </button>
        <button v-if="parents.has(item.id)" class="category-toggle" type="button" :aria-expanded="isExpanded(item.id)"
          :aria-label="`${isExpanded(item.id) ? '收起' : '展开'}${item.name}的子分类`" :aria-controls="`category-${item.id}`"
          @click="expanded.set(item.id, !isExpanded(item.id))">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m7 10 5 5 5-5" />
          </svg>
        </button>
      </div>
      <CategoryTree v-if="parents.has(item.id)" v-show="isExpanded(item.id)" :id="`category-${item.id}`" :categories="categories"
        :parent="item.id" :selected="selected" @select="emit('select', $event)" />
    </li>
  </ul>
</template>
