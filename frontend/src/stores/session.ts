import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { request, storedUserId, storeUserId } from '../api'
import { CATEGORY_LABELS, UNIT_LABELS } from '../labels'

export type MenuKey = 'products' | 'transactions' | 'imports' | 'mappings'

interface Bootstrap {
  displayName: string
  primaryColor: string
  menu: MenuKey[]
  statusLabels: Record<string, string>
  features: { showAmount: boolean }
  permissions: string[]
  demoMode: boolean
  demoImport: 'csv' | 'curl' | null
}

export const useSession = defineStore('session', () => {
  const config = ref<Bootstrap>()
  const users = ref<{ id: number; name: string; role: string }[]>([])
  const userId = ref<number>()
  const error = ref('')

  async function load(id = storedUserId()) {
    error.value = ''
    try {
      users.value = await request('demo-users')
      // 保存していた利用者がいなければ、最初の利用者にする
      const user = users.value.find((u) => u.id === id) ?? users.value[0]
      if (user) storeUserId(user.id)
      config.value = await request<Bootstrap>('bootstrap')
      userId.value = user?.id
    } catch (e) {
      error.value = (e as Error).message
    }
  }

  const can = (permission: string) => config.value?.permissions.includes(permission) ?? false
  const statusLabel = (status: string) => config.value?.statusLabels[status] ?? status
  /** 表示するメニュー。どの画面にも閲覧の権限が必要。 */
  const menu = computed(() => (can('data:read') ? (config.value?.menu ?? []) : []))
  const showAmount = computed(() => config.value?.features.showAmount ?? false)
  /** 対応表の標準コードを、画面の表示名にする。 */
  const standardLabel = (kind: string, code: string) =>
    (kind === 'category' ? CATEGORY_LABELS[code] : kind === 'unit' ? UNIT_LABELS[code] : config.value?.statusLabels[code]) ?? code

  return { config, menu, users, userId, error, load, can, statusLabel, standardLabel, showAmount }
})
