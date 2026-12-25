import { IngestError, type CanonicalRecord } from './model.js';

const MAX_INT = 2_147_483_647;

function text(value: string, name: string) {
  if (value.trim() === '' || value.length > 200 || value.includes('\0')) {
    throw new IngestError('INVALID_VALUE', `${name} は1〜200文字で指定してください`);
  }
}

function integer(value: number, min: number, name: string) {
  if (!Number.isInteger(value) || value < min || value > MAX_INT) {
    throw new IngestError('INVALID_VALUE', `${name} は${min}以上の整数で指定してください`);
  }
}

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  // 2026-02-30 のような日付は別の日に繰り上がるため、元の文字列と比べる
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function validate(record: CanonicalRecord): void {
  text(record.externalId, 'external_id');
  if (record.type === 'product') {
    text(record.name, '商品名');
    integer(record.dailyRate, 0, '日額');
    return;
  }
  text(record.customerCode, '取引先コード');
  text(record.customerName, '取引先名');
  if (!isDate(record.startDate) || !isDate(record.endDate)) {
    throw new IngestError('INVALID_VALUE', '開始日と終了日は実在する日付（YYYY-MM-DD）で指定してください');
  }
  if (record.endDate < record.startDate) {
    throw new IngestError('INVALID_VALUE', '終了日が開始日より前です');
  }
  if (record.lines.length === 0) throw new IngestError('INVALID_VALUE', '明細がありません');
  const numbers = new Set<number>();
  for (const line of record.lines) {
    integer(line.lineNo, 1, '明細番号');
    integer(line.quantity, 1, '数量');
    integer(line.unitPrice, 0, '単価');
    text(line.productExternalId, '商品の external_id');
    if (numbers.has(line.lineNo)) throw new IngestError('INVALID_VALUE', `明細番号 ${line.lineNo} が重複しています`);
    numbers.add(line.lineNo);
  }
}
