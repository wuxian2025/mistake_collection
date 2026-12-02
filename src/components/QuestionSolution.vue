<script setup lang="ts">
import { computed } from 'vue'
import QuestionImage from './QuestionImage.vue'
import type { QuestionFields } from '../lib/questionModel.ts'

const props = defineProps<{ question: QuestionFields }>()
const fields = computed(() => [
  { name: '参考答案', ai: props.question.answer_ai, text: props.question.answer_text, path: props.question.answer_image_path, label: '答案图' },
  { name: '解题解析', ai: props.question.explanation_ai, text: props.question.explanation_text, path: props.question.explanation_image_path, label: '解析图' },
  { name: '我的错答', text: props.question.wrong_answer },
  { name: '错因', text: props.question.mistake_reason },
  { name: '我的笔记', text: props.question.note },
])
</script>

<template>
  <section v-for="item in fields" :key="item.name">
    <h2>{{ item.name }} <span v-if="item.ai" class="badge complete">AI 辅助</span></h2>
    <p v-if="item.text.trim()" class="multiline">{{ item.text }}</p>
    <QuestionImage v-if="item.path && item.label" :path="item.path" :label="item.label" />
    <p v-if="!item.text.trim() && !item.path" class="muted small">尚未填写</p>
  </section>
</template>
