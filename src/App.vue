<script setup lang="ts">
import { ref } from 'vue'
import { session } from './lib/auth.ts'
import { client } from './lib/supabase.ts'
import { errorText } from './lib/questions.ts'

const signingOut = ref(false)
const error = ref('')
async function signOut() {
  if (!window.confirm('退出登录？当前页面中未保存的内容会丢失。')) return
  signingOut.value = true
  error.value = ''
  try {
    const { error: failure } = await client().auth.signOut({ scope: 'local' })
    if (failure) throw failure
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    signingOut.value = false
  }
}
</script>

<template>
  <header class="site-header">
    <div class="header-inner">
      <RouterLink :to="{ name: 'questions' }" class="brand">
        <span class="brand-mark" aria-hidden="true">✓</span>错题本
      </RouterLink>
      <div v-if="session" class="account">
        <span class="account-email" :title="session.user.email">{{ session.user.email }}</span>
        <RouterLink class="button quiet" :to="{ name: 'ai-settings' }">设置</RouterLink>
        <button type="button" class="button quiet" :disabled="signingOut" @click="signOut">退出</button>
      </div>
    </div>
  </header>
  <main class="shell">
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <RouterView v-slot="{ Component, route }">
      <component :is="Component" v-if="route.name === 'login' || session" :key="`${session?.user.id || ''}:${route.path}`" />
    </RouterView>
  </main>
</template>
