import { shallowRef } from 'vue'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase.ts'

export const session = shallowRef<Session | null>(null)
let authEventReceived = false
supabase?.auth.onAuthStateChange((_event, next) => {
  authEventReceived = true
  session.value = next
})

export const authReady = supabase?.auth.getSession().then(({ data }) => {
  if (!authEventReceived) session.value = data.session
}).catch(() => undefined) ?? Promise.resolve()

export function assertAccount(owner: string) {
  if (session.value?.user.id !== owner) throw new Error('登录账号已变更，请重新打开错题。')
}
