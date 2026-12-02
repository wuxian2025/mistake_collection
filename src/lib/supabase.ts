import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const supabase = url && key ? createClient(url, key, {
  auth: { detectSessionInUrl: false },
}) : null

export function client() {
  if (!supabase) throw new Error('请先配置 Supabase 项目地址和公开客户端 Key。')
  return supabase
}
