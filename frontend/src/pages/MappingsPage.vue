<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { request } from '../api'
import PageShell from '../components/PageShell.vue'
import { KIND_LABELS } from '../labels'
import { useSession } from '../stores/session'
import { useLoad } from '../useLoad'

interface Mappings {
  mappings: { id: number; kind: string; sourceCode: string; standardCode: string }[]
  standardCodes: Record<string, string[]>
}

const session = useSession()
const toast = useToast()
const { data, error, reload } = useLoad(() => request<Mappings>('mappings'))
const form = reactive({ kind: 'category', sourceCode: '', standardCode: '' })
const busy = ref(false)

const kinds = Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))
const standards = computed(() =>
  (data.value?.standardCodes[form.kind] ?? []).map((value) => ({ value, label: session.standardLabel(form.kind, value) })),
)
watch(() => form.kind, () => (form.standardCode = ''))

async function add() {
  busy.value = true
  try {
    await request('mappings', { method: 'POST', body: form })
    toast.add({ title: '対応を追加しました。失敗した件は「取り込み」で再処理してください', color: 'success' })
    form.sourceCode = ''
    await reload()
  } catch (e) {
    toast.add({ title: (e as Error).message, color: 'error' })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <PageShell title="対応表" :error="error">
    <p class="text-sm text-muted">ERPのコードを、このシステムで使う値に対応づけます。登録済みの対応は変更できません。</p>
    <form v-if="session.can('mapping:edit')" class="card flex flex-wrap items-end gap-3 p-5" @submit.prevent="add">
      <UFormField label="種類"><USelect v-model="form.kind" :items="kinds" class="w-40" /></UFormField>
      <UFormField label="ERPのコード"><UInput v-model="form.sourceCode" /></UFormField>
      <UFormField label="対応する値"><USelect v-model="form.standardCode" :items="standards" placeholder="選んでください" class="w-44" /></UFormField>
      <UButton type="submit" icon="i-lucide-plus" label="追加" :loading="busy" :disabled="!form.sourceCode.trim() || !form.standardCode" />
    </form>
    <p v-else class="text-sm text-muted">この利用者には、対応を追加する権限がありません。</p>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>種類</th><th>ERPのコード</th><th>対応する値</th></tr></thead>
        <tbody>
          <tr v-for="m in data?.mappings" :key="m.id">
            <td>{{ KIND_LABELS[m.kind] }}</td>
            <td>{{ m.sourceCode }}</td>
            <td>{{ session.standardLabel(m.kind, m.standardCode) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageShell>
</template>
