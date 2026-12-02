import { createApp, watch } from 'vue'
import { App as NativeApp } from '@capacitor/app'
import App from './App.vue'
import { session } from './lib/auth.ts'
import { onAndroid, restoredImage } from './lib/questionImages.ts'
import { router } from './router.ts'
import './style.css'

const app = createApp(App).use(router)
void router.isReady().then(() => {
  watch(() => session.value?.user.id, (owner) => {
    if (owner) return
    restoredImage.value = undefined
    if (router.currentRoute.value.name !== 'login') void router.replace({ name: 'login' })
  })
  if (onAndroid) {
    watch([restoredImage, () => session.value?.user.id], ([restored, owner]) => {
      if (!restored) return
      if (!owner || owner !== restored.target.owner) {
        restoredImage.value = undefined
        return
      }
      if (router.currentRoute.value.path !== restored.target.route) void router.replace(restored.target.route)
    }, { immediate: true })
    void NativeApp.addListener('backButton', ({ canGoBack }) => {
      const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')
      if (dialog) {
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
      }
      else if (canGoBack) router.back()
      else if (router.currentRoute.value.name !== 'questions' && session.value) void router.replace({ name: 'questions' })
      else void NativeApp.minimizeApp()
    })
  }
  app.mount('#app')
})
