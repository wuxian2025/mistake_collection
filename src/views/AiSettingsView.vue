<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { aiApi, aiReachable } from '../lib/ai.ts'
import type { AiProvider, AiProviderInput } from '../lib/aiTypes.ts'
import { errorText } from '../lib/questions.ts'

const providers = ref<AiProvider[]>([])
const selected = ref<AiProvider>()
const ready = ref(false)
const busy = ref(false)
const pending = ref('')
const error = ref('')
const feedback = ref('')
const key = ref('')
const empty: AiProviderInput = { name: '', baseUrl: '', protocol: 'chat', model: '', vision: false }
const values = reactive({ ...empty })
const keyRequired = computed(() => !selected.value || values.baseUrl.trim().replace(/\/+$/, '') !== selected.value.baseUrl)
const form = ref<HTMLFormElement>()

function edit(provider?: AiProvider) {
  selected.value = provider
  const { name, baseUrl, protocol, model, vision } = provider ?? empty
  Object.assign(values, { name, baseUrl, protocol, model, vision })
  key.value = ''
  feedback.value = ''
  error.value = ''
}

async function refresh() {
  providers.value = (await aiApi.list()).providers
  ready.value = true
}

async function action(label: string, run: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  pending.value = label
  error.value = ''
  feedback.value = ''
  try { await run() } catch (failure) { error.value = errorText(failure) }
  finally { busy.value = false; pending.value = '' }
}

function configure(kind: 'test' | 'save') {
  if (!form.value?.reportValidity()) return
  void action(kind === 'save' ? '保存中…' : '测试中…', async () => {
    const { provider } = await aiApi.configure(kind, { ...values, id: selected.value?.id, apiKey: key.value })
    if (kind === 'test') {
      feedback.value = values.vision ? '连接和示例图识别通过。未更改配置。' : '文字样例通过。未更改配置。'
      return
    }
    edit(provider)
    feedback.value = '已保存。生成时只使用标记为默认的配置。'
    await refresh()
  })
}

function setDefault(provider: AiProvider) {
  void action('切换中…', async () => {
    await aiApi.setDefault(provider.id)
    await refresh()
    feedback.value = '默认提供商已更新。'
  })
}

function remove(provider: AiProvider) {
  if (!window.confirm(`删除「${provider.name}」？不会更改已保存的错题。`)) return
  void action('删除中…', async () => {
    await aiApi.remove(provider.id)
    if (selected.value?.id === provider.id) edit()
    await refresh()
    feedback.value = '提供商已删除。'
  })
}

onMounted(() => { if (aiReachable) void action('读取中…', refresh) })
</script>

<template>
  <section class="form-stack">
    <div><RouterLink class="back-link" :to="{ name: 'questions' }">← 全部错题</RouterLink><h1>AI 设置</h1></div>
    <p class="muted">使用 OpenAI 兼容 API，不是 ChatGPT 会员登录。生成时仅将本题题干和所选题图发给默认提供商。</p>
    <p v-if="!aiReachable" class="notice">当前 Android 版本尚未配置 AI 接口。</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="pending || feedback" class="notice" role="status">{{ pending || feedback }}</p>
    <button v-if="aiReachable && !ready && !busy" class="button secondary" type="button" @click="action('读取中…', refresh)">重试</button>
    <template v-if="ready">
      <div class="panel form-stack">
        <div class="row wrap between"><h2>提供商</h2><button class="button secondary" type="button" :disabled="busy" @click="edit()">新增配置</button></div>
        <p v-if="!providers.some(provider => provider.isDefault)" class="muted">未选择默认提供商。</p>
        <div v-for="provider in providers" :key="provider.id" class="provider-row row between wrap">
          <div class="provider-name">
            <strong>{{ provider.name }}</strong> <span v-if="provider.isDefault" class="badge complete">默认</span>
            <p class="muted small">{{ provider.model }} · {{ provider.vision ? '支持读图' : '仅文字' }}</p>
          </div>
          <div class="row wrap">
            <button v-if="!provider.isDefault" class="button quiet" type="button" :disabled="busy" @click="setDefault(provider)">设为默认</button>
            <button class="button quiet" type="button" :disabled="busy" @click="edit(provider)">编辑</button>
            <button class="button danger quiet" type="button" :disabled="busy" @click="remove(provider)">删除</button>
          </div>
        </div>
      </div>
      <form ref="form" class="panel form-stack" @submit.prevent="configure('save')">
        <h2>{{ selected ? `编辑 · ${selected.name}` : '新增配置' }}</h2>
        <fieldset class="form-stack ai-fields" :disabled="busy">
          <legend class="visually-hidden">提供商配置</legend>
          <label>显示名称<input v-model="values.name" required maxlength="80" /></label>
          <label>API Base URL<input v-model="values.baseUrl" type="url" required maxlength="500" placeholder="https://api.openai.com/v1" /></label>
          <label>API 协议<select v-model="values.protocol"><option value="chat">Chat Completions</option><option value="responses">Responses</option></select></label>
          <label>模型 ID<input v-model="values.model" required maxlength="200" /></label>
          <label>API Key<input v-model="key" type="password" :required="keyRequired" maxlength="4000" autocomplete="new-password"
            :placeholder="keyRequired ? '填写此地址对应的 Key' : '已配置；留空则保留原 Key'" /></label>
          <label class="checkline"><input v-model="values.vision" type="checkbox" /> 模型支持读图</label>
          <p class="muted small">测试仅使用内置样例，可能产生少量调用费用，不会保存配置。</p>
          <div class="row wrap end">
            <button class="button secondary" type="button" @click="configure('test')">测试连接</button>
            <button class="button primary" type="submit">保存配置</button>
          </div>
        </fieldset>
      </form>
    </template>
  </section>
</template>
