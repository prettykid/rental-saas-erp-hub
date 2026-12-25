<script setup lang="ts">
import { ja } from '@nuxt/ui/locale'
import { computed, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { useSession, type MenuKey } from './stores/session'

const route = useRoute()
const session = useSession()

// ボタンや選択中のメニューの色を、会社の設定に合わせる
const appConfig = useAppConfig()
watchEffect(() => {
  if (session.config) appConfig.ui.colors.primary = session.config.primaryColor
})

const MENU: Record<MenuKey, { label: string; icon: string }> = {
  products: { label: '商品', icon: 'i-lucide-folder' },
  transactions: { label: '取引', icon: 'i-lucide-file-text' },
  imports: { label: '取り込み', icon: 'i-lucide-upload' },
  mappings: { label: '対応表', icon: 'i-lucide-link' },
}
const items = computed(() =>
  session.menu.map((key) => ({ ...MENU[key], to: `/${key}`, active: route.meta.menu === key })),
)
const userItems = computed(() => session.users.map((u) => ({ label: u.name, value: u.id })))
</script>

<template>
  <UApp :locale="ja" :toaster="{ position: 'top-center' }">
    <UDashboardGroup v-if="session.config && !session.error">
      <UDashboardSidebar collapsible :ui="{ footer: 'border-t border-default' }">
        <template #header="{ collapsed }">
          <span class="flex items-center gap-2.5 font-bold">
            <span class="grid size-8 place-items-center rounded-lg bg-primary text-inverted">
              <UIcon name="i-lucide-git-merge" class="size-4.5" />
            </span>
            <span v-if="!collapsed">ERP Hub<br /><span class="text-xs font-normal text-muted">{{ session.config.displayName }}</span></span>
          </span>
        </template>
        <template #default="{ collapsed }">
          <UNavigationMenu :collapsed="collapsed" :items="items" orientation="vertical" aria-label="メインメニュー" />
        </template>
        <template #footer="{ collapsed }">
          <UFormField v-show="!collapsed" label="利用者（デモ用・認証ではありません）" class="w-full">
            <USelect
              :model-value="session.userId"
              :items="userItems"
              class="w-full"
              @update:model-value="(id) => session.load(Number(id))"
            />
          </UFormField>
        </template>
      </UDashboardSidebar>
      <!-- 利用者を変えたら、画面を読み直す -->
      <RouterView v-if="session.menu.length" :key="`${session.userId}:${route.path}`" />
      <p v-else class="m-auto p-6 text-muted">この利用者には閲覧の権限がありません。</p>
    </UDashboardGroup>
    <div v-else class="grid min-h-screen place-items-center gap-4 p-6 text-center">
      <div v-if="session.error" class="flex flex-col items-center gap-3">
        <p>{{ session.error }}</p>
        <UButton label="もう一度読み込む" @click="session.load()" />
      </div>
      <p v-else class="text-muted">読み込み中…</p>
    </div>
  </UApp>
</template>
