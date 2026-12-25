export const CATEGORY_LABELS: Record<string, string> = { power: '電源', lifting: '高所作業', measurement: '測量' }
export const UNIT_LABELS: Record<string, string> = { piece: '台', set: '式' }
export const KIND_LABELS: Record<string, string> = { category: 'カテゴリー', unit: '単位', status: '取引の状態' }
export const TYPE_LABELS: Record<string, string> = { product: '商品', transaction: '取引' }
export const RECORD_STATUS = {
  received: { label: '未処理', color: 'neutral' },
  applied: { label: '反映', color: 'success' },
  skipped: { label: '対象外（同じか古い）', color: 'neutral' },
  failed: { label: '失敗', color: 'error' },
} as const

export const yen = (value: number) => `${value.toLocaleString('ja-JP')}円`
export const day = (value: string) => value.slice(0, 10)
export const dateTime = (value: string) => new Date(value).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })
