import { createRouter, createWebHashHistory } from 'vue-router'
import { authReady, session } from './lib/auth.ts'

export function loginDestination(next: unknown) {
  return typeof next === 'string' && /^(?:\/questions(?:\/|$)|\/settings(?:\/ai)?$)/.test(next) ? next : '/questions'
}

export const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/', redirect: '/questions' },
    { path: '/login', name: 'login', component: () => import('./views/LoginView.vue') },
    { path: '/questions', name: 'questions', component: () => import('./views/QuestionsView.vue') },
    { path: '/questions/today', name: 'today', component: () => import('./views/QuestionsView.vue') },
    { path: '/questions/categories', name: 'categories', component: () => import('./views/CategoriesView.vue') },
    { path: '/questions/:id/practice', name: 'practice', component: () => import('./views/PracticeView.vue') },
    { path: '/questions/new', name: 'new', component: () => import('./views/QuestionEditorView.vue') },
    { path: '/questions/:id', name: 'question', component: () => import('./views/QuestionDetailView.vue') },
    { path: '/questions/:id/edit', name: 'edit', component: () => import('./views/QuestionEditorView.vue') },
    { path: '/settings', name: 'settings', component: () => import('./views/SettingsView.vue') },
    { path: '/settings/ai', name: 'ai-settings', component: () => import('./views/AiSettingsView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/questions' },
  ],
})

router.beforeEach(async (to) => {
  await authReady
  if (!session.value && to.name !== 'login') return { name: 'login', query: { next: to.fullPath } }
  if (session.value && to.name === 'login') return loginDestination(to.query.next)
})
