<script setup lang="ts">
const toast = useToast()

// 画面を開いた時刻を更新日時にする。同じコマンドを2回実行すると、2回目は「対象外」になる
const now = new Date().toISOString()
const command = (path: string, body: unknown) =>
  [
    `curl -X POST ${window.location.origin}/api/ingest/${path} \\`,
    `  -H 'content-type: application/json' \\`,
    // docker-compose.yml にある、ローカルで試すための値
    `  -H 'x-api-key: local-demo-key' \\`,
    `  -d '${JSON.stringify(body)}'`,
  ].join('\n')

const item = (itemCode: string, itemName: string, categoryCode: string) => ({
  items: [{ itemCode, itemName, categoryCode, unitCode: 'EA', dailyRate: 1800, available: true, updatedAt: now }],
})

const EXAMPLES = [
  { label: '新しい商品を送る', note: '商品が1件増えます。', text: command('products', item('A-PUMP-02', '水中ポンプ', 'C10')) },
  {
    label: '取引の状態を更新する',
    note: 'SO-1001 が出荷済みに変わります。',
    text: command('transactions', {
      orders: [
        {
          orderNo: 'SO-1001',
          customer: { code: 'K001', name: '架空建設株式会社' },
          statusCode: '20',
          rentalStart: '2026-12-07',
          rentalEnd: '2026-12-11',
          updatedAt: now,
          lines: [
            { lineNo: 1, itemCode: 'A-GEN-25', qty: 2, unitPrice: 8000 },
            { lineNo: 2, itemCode: 'A-LIFT-08', qty: 1, unitPrice: 11500 },
          ],
        },
      ],
    }),
  },
  { label: '知らないコードを送る', note: '分類コード C88 の対応がないため、失敗します。', text: command('products', item('A-FAN-03', '送風機', 'C88')) },
]

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: 'コピーしました。ターミナルに貼り付けて実行し、「更新」を押してください', color: 'success' })
  } catch {
    toast.add({ title: 'コピーできませんでした。コマンドを選択してコピーしてください', color: 'error' })
  }
}
</script>

<template>
  <section class="card p-5">
    <h2 class="font-bold">ERPからの送信を試す</h2>
    <p class="text-sm text-muted">この会社のデータは、ERPがAPIへ送ります。次のコマンドがERPの代わりになります。</p>
    <details v-for="e in EXAMPLES" :key="e.label" class="mt-3 rounded-md border border-default p-3">
      <summary class="cursor-pointer">
        <span class="font-medium">{{ e.label }}</span>
        <span class="ml-2 text-sm text-muted">{{ e.note }}</span>
      </summary>
      <pre class="mt-3 rounded bg-elevated p-3 text-xs break-all whitespace-pre-wrap">{{ e.text }}</pre>
      <UButton class="mt-2" size="sm" variant="outline" icon="i-lucide-copy" label="コピー" :aria-label="`${e.label}のコマンドをコピー`" @click="copy(e.text)" />
    </details>
  </section>
</template>
