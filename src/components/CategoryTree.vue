<script setup lang="ts">
import { computed } from 'vue'
import type { Category } from '../lib/categories.ts'

const props = withDefaults(defineProps<{ categories: Category[]; parent?: string | null; selected: string | null }>(), { parent: null })
const emit = defineEmits<{ select: [id: string] }>()
const children = computed(() => props.categories.filter((item) => item.parent_id === props.parent))
</script>

<template>
  <ul v-if="children.length" class="category-tree">
    <li v-for="item in children" :key="item.id">
      <details v-if="categories.some(child => child.parent_id === item.id)">
        <summary>{{ item.name }}</summary>
        <button type="button" class="button quiet" :aria-pressed="selected === item.id" @click="emit('select', item.id)">筛选此分类及下级</button>
        <CategoryTree :categories="categories" :parent="item.id" :selected="selected" @select="emit('select', $event)" />
      </details>
      <button v-else type="button" class="button quiet" :aria-pressed="selected === item.id" @click="emit('select', item.id)">{{ item.name }}</button>
    </li>
  </ul>
</template>
