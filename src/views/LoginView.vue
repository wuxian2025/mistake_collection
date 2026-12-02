<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { apiReady } from '../lib/api.ts'
import { signIn as login } from '../lib/auth.ts'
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
    await login(email.value.trim(), password.value)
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
    <p v-if="!apiReady" role="alert" class="notice">当前安装包尚未配置服务地址，请按 README 重新打包。</p>
    <form class="form-stack" @submit.prevent="signIn">
      <label>邮箱<input v-model="email" type="email" autocomplete="username" required /></label>
      <label>密码<input v-model="password" type="password" autocomplete="current-password" required /></label>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <button class="button primary" type="submit" :disabled="busy || !apiReady">{{ busy ? '登录中…' : '登录' }}</button>
    </form>
  </section>
</template>
