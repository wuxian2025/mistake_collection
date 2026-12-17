import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  base: './',
  plugins: [vue()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5175',
        configure(proxy) {
          // Keep the API's same-origin check aligned with the browser origin in local dev.
          proxy.on('proxyReq', (proxyRequest, request) => {
            const origin = request.headers.origin
            if (origin) {
              try { proxyRequest.setHeader('host', new URL(origin).host) } catch { /* API rejects malformed origins. */ }
            }
          })
        },
      },
    },
  },
})
