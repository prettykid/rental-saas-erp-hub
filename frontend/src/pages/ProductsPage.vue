<script setup lang="ts">
import { reactive, watch } from 'vue'
import { query, request } from '../api'
import PageShell from '../components/PageShell.vue'
import { CATEGORY_LABELS, UNIT_LABELS, yen } from '../labels'
import { useSession } from '../stores/session'
import { useLoad } from '../useLoad'

interface Product {
  id: number
  externalId: string
  name: string
  category: string
  unit: string
  dailyRate: number
  active: boolean
}

const session = useSession()
const filter = reactive({ q: '', category: 'all' })
const categories = [{ label: 'すべてのカテゴリー', value: 'all' }, ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))]
const { data, error, reload } = useLoad(() =>
  request<Product[]>(`products${query({ q: filter.q, category: filter.category === 'all' ? undefined : filter.category })}`),
)
watch(filter, reload)
</script>

<template>
  <PageShell title="商品" :error="error">
    <div class="flex flex-wrap gap-3">
      <UInput v-model="filter.q" icon="i-lucide-search" placeholder="商品名・商品コード" aria-label="検索" />
      <USelect v-model="filter.category" :items="categories" class="w-52" aria-label="カテゴリー" />
    </div>
    <div class="card">
      <table class="data-table">
        <thead>
          <tr>
            <th>商品コード</th>
            <th>商品名</th>
            <th>カテゴリー</th>
            <th>単位</th>
            <th v-if="session.showAmount">日額</th>
            <th>取扱</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in data" :key="p.id">
            <td>{{ p.externalId }}</td>
            <td>{{ p.name }}</td>
            <td>{{ CATEGORY_LABELS[p.category] ?? p.category }}</td>
            <td>{{ UNIT_LABELS[p.unit] ?? p.unit }}</td>
            <td v-if="session.showAmount">{{ yen(p.dailyRate) }}</td>
            <td><UBadge :color="p.active ? 'success' : 'neutral'" variant="subtle">{{ p.active ? '取扱中' : '取扱終了' }}</UBadge></td>
          </tr>
          <tr v-if="data && !data.length">
            <td :colspan="session.showAmount ? 6 : 5" class="text-muted">該当する商品はありません</td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageShell>
</template>
