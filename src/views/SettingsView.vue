<script setup lang="ts">
import { ref } from 'vue'
import { changePassword, session } from '../lib/auth.ts'
import { errorText } from '../lib/questions.ts'

const current = ref('')
const password = ref('')
const confirmation = ref('')
const busy = ref(false)
const error = ref('')
const saved = ref(false)

async function save() {
  if (busy.value) return
  error.value = ''
  saved.value = false
  if (password.value !== confirmation.value) {
    error.value = '两次输入的新密码不一致。'
    return
  }
  busy.value = true
  try {
    await changePassword(current.value, password.value)
    current.value = password.value = confirmation.value = ''
    saved.value = true
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="form-stack">
    <div>
      <RouterLink class="back-link" :to="{ name: 'questions' }">← 全部错题</RouterLink>
      <div class="row wrap between">
        <h1>设置</h1>
        <RouterLink class="button secondary" :to="{ name: 'ai-settings' }">AI 设置</RouterLink>
      </div>
    </div>
    <form class="panel form-stack" @submit.prevent="save">
      <h2>修改密码</h2>
      <p class="muted small">新密码须为 7 到 256 个字符，且至少包含一个英文字母和一个数字。修改后，其他设备需要重新登录。</p>
      <input type="hidden" name="username" autocomplete="username" :value="session?.user.email" />
      <label>当前密码<input v-model="current" name="current-password" type="password" autocomplete="current-password" required maxlength="256" :readonly="busy" /></label>
      <label>新密码<input v-model="password" name="new-password" type="password" autocomplete="new-password" required minlength="7" maxlength="256" pattern="(?=.*[A-Za-z])(?=.*[0-9]).{7,256}" title="密码须至少包含一个英文字母和一个数字" :readonly="busy" /></label>
      <label>确认新密码<input v-model="confirmation" name="confirm-password" type="password" autocomplete="new-password" required minlength="7" maxlength="256" pattern="(?=.*[A-Za-z])(?=.*[0-9]).{7,256}" title="密码须至少包含一个英文字母和一个数字" :readonly="busy" /></label>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="saved" class="notice" role="status">密码已修改。</p>
      <div class="row end"><button class="button primary" type="submit" :disabled="busy">{{ busy ? '修改中…' : '修改密码' }}</button></div>
    </form>
  </section>
</template>
