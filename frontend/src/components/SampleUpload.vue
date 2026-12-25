<script setup lang="ts">
defineProps<{ busy: boolean }>()
const emit = defineEmits<{ upload: [type: 'product' | 'transaction', file: File] }>()

const SAMPLES = [
  { name: 'new-products.csv', type: 'product', label: '新しい商品', note: '2件が増え、B-1001 が取扱終了に変わります。' },
  { name: 'new-transactions.csv', type: 'transaction', label: '取引の更新', note: 'B-J0002 が返却完了になり、B-J0004 が増えます。' },
  { name: 'error-products.csv', type: 'product', label: '誤りを含む商品', note: '1件は反映され、知らない単位と負の日額の2件が失敗します。' },
] as const

async function send(sample: (typeof SAMPLES)[number]) {
  // 手元のファイルを選んだ場合と同じ受信口に送る
  const blob = await (await fetch(`/samples/${sample.name}`)).blob()
  emit('upload', sample.type, new File([blob], sample.name, { type: 'text/csv' }))
}
</script>

<template>
  <section class="card p-5">
    <h2 class="font-bold">サンプルで試す</h2>
    <p class="text-sm text-muted">同じファイルを2回取り込むと、2回目は「対象外」になります。</p>
    <p class="text-sm text-muted">
      ダウンロードして修正する場合は、変えた行の「更新日時」を新しくし、Shift_JIS のまま保存して、上の「ファイルを選ぶ」から取り込んでください。
    </p>
    <ul class="mt-3 flex flex-col divide-y divide-default">
      <li v-for="s in SAMPLES" :key="s.name" class="flex flex-wrap items-center gap-3 py-2.5">
        <div class="min-w-0 grow">
          <p class="font-medium">{{ s.label }}</p>
          <p class="text-sm text-muted">{{ s.note }}</p>
        </div>
        <UButton
          size="sm"
          variant="outline"
          color="neutral"
          icon="i-lucide-arrow-down"
          label="ダウンロード"
          :href="`/samples/${s.name}`"
          :download="s.name"
          external
          :aria-label="`${s.name}をダウンロード`"
        />
        <UButton size="sm" variant="outline" icon="i-lucide-upload" label="取り込む" :disabled="busy" :aria-label="`${s.label}を取り込む`" @click="send(s)" />
      </li>
    </ul>
  </section>
</template>
