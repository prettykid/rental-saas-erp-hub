import './style.css'
import { addCollection } from '@iconify/vue'
import ui from '@nuxt/ui/vue-plugin'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import lucide from './icons.json'
import { router } from './router'

// アイコンは外部から取得せず、使う分だけを同梱する（Lucide, ISC License）。
addCollection(lucide)
createApp(App).use(createPinia()).use(router).use(ui).mount('#app')
