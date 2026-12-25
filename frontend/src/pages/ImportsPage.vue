<script setup lang="ts">
import { computed, ref } from 'vue'
import { query, request } from '../api'
import CurlExamples from '../components/CurlExamples.vue'
import PageShell from '../components/PageShell.vue'
import SampleUpload from '../components/SampleUpload.vue'
import { dateTime, RECORD_STATUS, TYPE_LABELS } from '../labels'
import { useSession } from '../stores/session'
import { useLoad } from '../useLoad'

type Status = keyof typeof RECORD_STATUS
interface InboundRecord {
  id: number
  batchId: number
  type: string
  externalId: string
  sourceUpdatedAt: string
  status: Status
  errorCode: string | null
  errorDetail: string | null
  raw: unknown
}

const session = useSession()
const status = ref<Status>()
const selected = ref<number[]>([])
const opened = ref<number>()
const busy = ref(false)
const { data, error, reload } = useLoad(() =>
  request<{ counts: Record<Status, number>; records: InboundRecord[] }>(`imports${query({ status: status.value })}`),
)

const failedIds = computed(() => data.value?.records.filter((r) => r.status === 'failed').map((r) => r.id) ?? [])
const canReprocess = computed(() => session.can('record:reprocess'))
/** 再処理できない理由や、次にする操作。ボタンが押せない理由が分かるようにする。 */
const hint = computed(() => {
  if (!data.value) return ''
  if (!canReprocess.value) return 'この利用者には、再処理の権限がありません。'
  if (!data.value.counts.failed) return '失敗した件がないため、再処理するものはありません。'
  return selected.value.length ? '' : '再処理する場合は、失敗した件を選んでください。'
})
const allSelected = computed({
  get: () => failedIds.value.length > 0 && selected.value.length === failedIds.value.length,
  set: (value: boolean) => (selected.value = value ? [...failedIds.value] : []),
})

function show(next?: Status) {
  status.value = next
  selected.value = []
  return reload()
}

const uploadType = ref<'product' | 'transaction'>('product')
const file = ref<File>()
const fileInput = ref<HTMLInputElement>()
const uploading = ref(false)
const message = ref('')

async function send(type: 'product' | 'transaction', target: File) {
  uploading.value = true
  message.value = ''
  const form = new FormData()
  form.append('type', type)
  form.append('file', target)
  try {
    const { batchId, accepted } = await request<{ batchId: number; accepted: number }>('imports/csv', { method: 'POST', body: form })
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await show()
    // 受け付けた件数だけでは何が起きたか分からないため、今回のファイルの結果を数える
    const mine = data.value?.records.filter((r) => r.batchId === batchId) ?? []
    const results = Object.entries(RECORD_STATUS)
      .map(([key, meta]) => ({ label: meta.label, count: mine.filter((r) => r.status === key).length }))
      .filter((r) => r.count)
    message.value = `${target.name}: ${accepted}件を受け付けました（${results.map((r) => `${r.label} ${r.count}件`).join('、')}）`
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    uploading.value = false
  }
}

async function upload() {
  // ファイルを選ぶ前に押した場合は、選ぶ画面を開く
  if (!file.value) return fileInput.value?.click()
  await send(uploadType.value, file.value)
  file.value = undefined
  if (fileInput.value) fileInput.value.value = ''
}

async function reprocess() {
  busy.value = true
  try {
    await request('imports/reprocess', { method: 'POST', body: { ids: selected.value } })
    // ワーカーは1秒ごとに処理するため、少し待ってから読み直す
    await new Promise((resolve) => setTimeout(resolve, 1500))
    selected.value = []
    await reload()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <PageShell title="取り込み" :error="error">
    <template #actions>
      <UButton v-if="canReprocess" :disabled="!selected.length" :loading="busy" icon="i-lucide-rotate-ccw" :label="`再処理（${selected.length}件）`" @click="reprocess" />
      <UButton variant="outline" color="neutral" icon="i-lucide-refresh-cw" label="更新" @click="reload" />
    </template>
    <form v-if="session.can('import:upload')" class="card flex flex-wrap items-end gap-3 p-5" @submit.prevent="upload">
      <UFormField label="データの種類">
        <USelect v-model="uploadType" :items="Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))" class="w-32" />
      </UFormField>
      <UFormField label="CSVファイル（Shift_JIS）">
        <div class="flex items-center gap-3">
          <UButton variant="outline" color="neutral" icon="i-lucide-folder-open" label="ファイルを選ぶ" :disabled="uploading" @click="fileInput?.click()" />
          <span class="text-sm" :class="{ 'text-muted': !file }">{{ file?.name ?? '選択されていません' }}</span>
        </div>
        <input ref="fileInput" type="file" accept=".csv,text/csv" class="hidden" aria-label="CSVファイル" @change="file = ($event.target as HTMLInputElement).files?.[0]" />
      </UFormField>
      <UButton type="submit" icon="i-lucide-upload" label="取り込む" :loading="uploading" />
      <p v-if="message" role="status" class="w-full text-sm text-success">{{ message }}</p>
    </form>
    <SampleUpload v-if="session.config?.demoImport === 'csv' && session.can('import:upload')" :busy="uploading" @upload="send" />
    <CurlExamples v-if="session.config?.demoImport === 'curl'" />
    <div class="flex flex-wrap gap-2">
      <UButton :variant="status ? 'outline' : 'solid'" color="neutral" label="すべて" @click="show()" />
      <UButton
        v-for="(meta, key) in RECORD_STATUS"
        :key="key"
        :variant="status === key ? 'solid' : 'outline'"
        color="neutral"
        :label="`${meta.label} ${data?.counts[key] ?? 0}件`"
        @click="show(key)"
      />
    </div>
    <p v-if="hint" class="text-sm text-muted">{{ hint }}</p>
    <div class="card">
      <table class="data-table">
        <thead>
          <tr>
            <th v-if="canReprocess"><UCheckbox v-model="allSelected" :disabled="!failedIds.length" aria-label="失敗をすべて選択" /></th>
            <th>種類</th>
            <th>コード</th>
            <th>ERPの更新日時</th>
            <th>結果</th>
            <th>理由</th>
            <th>原本</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="r in data?.records" :key="r.id">
            <tr>
              <td v-if="canReprocess">
                <input v-if="r.status === 'failed'" v-model="selected" type="checkbox" :value="r.id" :aria-label="`${r.externalId} を選択`" />
              </td>
              <td>{{ TYPE_LABELS[r.type] }}</td>
              <td>{{ r.externalId }}</td>
              <td>{{ dateTime(r.sourceUpdatedAt) }}</td>
              <td><UBadge :color="RECORD_STATUS[r.status].color" variant="subtle">{{ RECORD_STATUS[r.status].label }}</UBadge></td>
              <td>
                {{ r.errorDetail }}
                <RouterLink v-if="r.errorCode === 'UNKNOWN_CODE' && session.can('mapping:edit')" to="/mappings" class="link ml-2">対応を追加</RouterLink>
              </td>
              <!-- 原本には金額が含まれるため、金額を表示しない会社では出さない -->
              <td>
                <UButton v-if="session.showAmount" size="xs" variant="ghost" :label="opened === r.id ? '閉じる' : '表示'" @click="opened = opened === r.id ? undefined : r.id" />
              </td>
            </tr>
            <tr v-if="opened === r.id">
              <td :colspan="canReprocess ? 7 : 6"><pre class="overflow-x-auto text-xs">{{ JSON.stringify(r.raw, null, 2) }}</pre></td>
            </tr>
          </template>
          <tr v-if="data && !data.records.length">
            <td :colspan="canReprocess ? 7 : 6" class="text-muted">該当する受信データはありません</td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageShell>
</template>
