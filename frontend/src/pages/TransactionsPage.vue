<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { query, request } from '../api'
import PageShell from '../components/PageShell.vue'
import { day } from '../labels'
import { useSession } from '../stores/session'
import { useLoad } from '../useLoad'

interface Transaction {
  id: number
  externalId: string
  customerCode: string
  customerName: string
  status: string
  startDate: string
  endDate: string
}

const session = useSession()
const filter = reactive({ q: '', status: 'all', from: '', to: '' })
const statuses = computed(() => [
  { label: 'すべての状態', value: 'all' },
  ...Object.entries(session.config?.statusLabels ?? {}).map(([value, label]) => ({ value, label })),
])
const { data, error, reload } = useLoad(() =>
  request<Transaction[]>(`transactions${query({ ...filter, status: filter.status === 'all' ? undefined : filter.status })}`),
)
watch(filter, reload)
</script>

<template>
  <PageShell title="取引" :error="error">
    <div class="flex flex-wrap items-center gap-3">
      <UInput v-model="filter.q" icon="i-lucide-search" placeholder="取引番号・取引先" aria-label="検索" />
      <USelect v-model="filter.status" :items="statuses" class="w-44" aria-label="状態" />
      <UInput v-model="filter.from" type="date" aria-label="期間の開始" />
      <span class="text-muted">〜</span>
      <UInput v-model="filter.to" type="date" aria-label="期間の終了" />
    </div>
    <div class="card">
      <table class="data-table">
        <thead>
          <tr>
            <th>取引番号</th>
            <th>取引先</th>
            <th>状態</th>
            <th>レンタル期間</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="t in data" :key="t.id">
            <td><RouterLink :to="`/transactions/${t.id}`" class="link">{{ t.externalId }}</RouterLink></td>
            <td>{{ t.customerName }}</td>
            <td><UBadge variant="subtle">{{ session.statusLabel(t.status) }}</UBadge></td>
            <td>{{ day(t.startDate) }} 〜 {{ day(t.endDate) }}</td>
          </tr>
          <tr v-if="data && !data.length">
            <td colspan="4" class="text-muted">該当する取引はありません</td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageShell>
</template>
