import ui from '@nuxt/ui/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [vue(), ui({ colorMode: false, ui: { colors: { primary: 'indigo', neutral: 'slate' } } })],
  server: { proxy: { '/api': 'http://127.0.0.1:3100' } },
})
