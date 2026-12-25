<script setup lang="ts">
import { useRoute } from 'vue-router'
import { request } from '../api'
import PageShell from '../components/PageShell.vue'
import { dateTime, day, yen } from '../labels'
import { useSession } from '../stores/session'
import { useLoad } from '../useLoad'

interface Detail {
  externalId: string
  customerCode: string
  customerName: string
  status: string
  startDate: string
  endDate: string
  lines: { id: number; lineNo: number; quantity: number; unitPrice: number; product: { externalId: string; name: string } }[]
  record: { id: number; raw: unknown; sourceUpdatedAt: string } | null
}

const session = useSession()
const route = useRoute()
const { data, error } = useLoad(() => request<Detail>(`transactions/${route.params.id}`))
</script>

<template>
  <PageShell :title="data ? `取引 ${data.externalId}` : '取引'" :error="error">
    <template #actions><UButton to="/transactions" variant="ghost" icon="i-lucide-arrow-left" label="一覧へ" /></template>
    <template v-if="data">
      <dl class="card grid gap-4 p-5 sm:grid-cols-3">
        <div><dt class="text-sm text-muted">取引先</dt><dd>{{ data.customerName }}（{{ data.customerCode }}）</dd></div>
        <div><dt class="text-sm text-muted">状態</dt><dd><UBadge variant="subtle">{{ session.statusLabel(data.status) }}</UBadge></dd></div>
        <div><dt class="text-sm text-muted">レンタル期間</dt><dd>{{ day(data.startDate) }} 〜 {{ day(data.endDate) }}</dd></div>
      </dl>
      <div class="card">
        <table class="data-table">
          <thead>
            <tr><th>明細</th><th>商品コード</th><th>商品名</th><th>数量</th><th v-if="session.showAmount">単価</th></tr>
          </thead>
          <tbody>
            <tr v-for="line in data.lines" :key="line.id">
              <td>{{ line.lineNo }}</td>
              <td>{{ line.product.externalId }}</td>
              <td>{{ line.product.name }}</td>
              <td>{{ line.quantity }}</td>
              <td v-if="session.showAmount">{{ yen(line.unitPrice) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <!-- 原本には金額が含まれるため、金額を表示しない会社では出さない -->
      <details v-if="data.record && session.showAmount" class="card p-5">
        <summary class="cursor-pointer font-medium">元の受信データ（ERPの更新日時: {{ dateTime(data.record.sourceUpdatedAt) }}）</summary>
        <pre class="mt-3 overflow-x-auto text-xs">{{ JSON.stringify(data.record.raw, null, 2) }}</pre>
      </details>
    </template>
  </PageShell>
</template>
