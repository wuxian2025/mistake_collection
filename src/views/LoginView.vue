<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { client, supabase } from '../lib/supabase.ts'
import { errorText } from '../lib/questions.ts'

const route = useRoute()
const router = useRouter()
const email = ref('')
const password = ref('')
const busy = ref(false)
const error = ref('')

async function signIn() {
  busy.value = true
  error.value = ''
  try {
    const { error: failure } = await client().auth.signInWithPassword({ email: email.value.trim(), password: password.value })
    if (failure) throw failure
    password.value = ''
    const next = route.query.next
    await router.replace(typeof next === 'string' && (/^(?:\/questions(?:\/|$)|\/settings\/ai$)/).test(next) ? next : '/questions')
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="panel login-panel">
    <h1>登录错题本</h1>
    <p class="muted">电脑和安卓使用同一个账号，即可查看同一份错题。</p>
    <p v-if="!supabase" role="alert" class="notice">应用尚未配置数据库，请按 README 设置 Supabase 项目地址和公开 Key。</p>
    <form class="form-stack" @submit.prevent="signIn">
      <label>邮箱<input v-model="email" type="email" autocomplete="username" required /></label>
      <label>密码<input v-model="password" type="password" autocomplete="current-password" required /></label>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <button class="button primary" type="submit" :disabled="busy || !supabase">{{ busy ? '登录中…' : '登录' }}</button>
    </form>
  </section>
</template>
