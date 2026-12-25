import { parse } from 'csv-parse/sync';
import type { Envelope, ErpAdapter } from '../../core/erp-adapter.js';
import { IngestError, type CanonicalRecord, type RecordType } from '../../core/model.js';

type Row = Record<string, string>;

const MAX_ROWS = 5000;
const ID_COLUMN = { product: '商品番号', transaction: '取引番号' } as const;
// 取引の明細ごとに繰り返される項目。同じ取引の中では同じ値になる
const HEADER_COLUMNS = ['得意先コード', '得意先名', '状態区分', '開始日', '終了日', '更新日時'];
const COLUMNS = {
  product: ['商品番号', '商品名称', '分類コード', '単位コード', '日額', '取扱区分', '更新日時'],
  transaction: ['取引番号', ...HEADER_COLUMNS, '行番号', '商品番号', '数量', '単価'],
};

const format = (message: string) => new IngestError('INVALID_FORMAT', message);

/** Shift_JIS のファイルを文字列にする。読めない文字を置き換えず、全体を断る。 */
export function decodeShiftJis(bytes: Uint8Array): string {
  try {
    const text = new TextDecoder('shift_jis', { fatal: true }).decode(bytes);
    if (text.includes('\0')) throw new Error('NUL');
    return text;
  } catch {
    throw format('Shift_JIS のCSVとして読めません');
  }
}

function rows(type: RecordType, text: string): Row[] {
  let table: string[][];
  try {
    table = parse(text, { skip_empty_lines: true });
  } catch {
    throw format('CSVの形式が正しくありません（引用符や列の数を確認してください）');
  }
  const [header = [], ...body] = table;
  const missing = COLUMNS[type].filter((column) => !header.includes(column));
  if (missing.length) throw format(`列がありません: ${missing.join('、')}`);
  if (new Set(header).size !== header.length) throw format('同じ名前の列があります');
  if (body.length === 0) throw format('データの行がありません');
  if (body.length > MAX_ROWS) throw format(`一度に取り込めるのは${MAX_ROWS}行までです`);
  return body.map((values) => Object.fromEntries(header.map((name, i) => [name, values[i]!])));
}

// 表計算ソフトで保存すると「2026/12/7」「9:00」のように、先頭の0と秒が省かれることがある
const DATE = String.raw`(\d{4})\/(\d{1,2})\/(\d{1,2})`;
const DATE_ONLY = new RegExp(`^${DATE}$`);
const DATE_TIME = new RegExp(String.raw`^${DATE} (\d{1,2}):(\d{2})(?::(\d{2}))?$`);

const isoDate = (match: RegExpExecArray) => `${match[1]}-${match[2]!.padStart(2, '0')}-${match[3]!.padStart(2, '0')}`;

/** 「2026/12/07」を「2026-12-07」にする。実在する日付かどうかはコアが確かめる。 */
function date(value: string, name: string): string {
  const match = DATE_ONLY.exec(value);
  if (!match) throw new IngestError('INVALID_VALUE', `${name} は YYYY/MM/DD で指定してください`);
  return isoDate(match);
}

/** タイムゾーンのない日時は、JSTとして扱う。 */
function updatedAt(value: string): Date {
  const match = DATE_TIME.exec(value);
  const day = match && isoDate(match);
  const result = match ? new Date(`${day}T${match[4]!.padStart(2, '0')}:${match[5]}:${match[6] ?? '00'}+09:00`) : undefined;
  if (!day || !result || Number.isNaN(result.getTime()) || !new Date(`${day}T00:00:00Z`).toJSON()?.startsWith(day)) {
    throw format('更新日時は YYYY/MM/DD HH:MM:SS で指定してください');
  }
  return result;
}

function integer(value: string, name: string): number {
  if (!/^-?\d+$/.test(value)) throw new IngestError('INVALID_VALUE', `${name} は整数で指定してください`);
  return Number(value);
}

/** company-b のERPが出力するCSV。 */
export class CsvFileAdapter implements ErpAdapter {
  readonly provider = 'csv-file';

  split(type: RecordType, body: unknown): Envelope[] {
    if (typeof body !== 'string') throw format('CSVファイルを指定してください');
    const groups = new Map<string, Row[]>();
    const list = rows(type, body);
    for (const [index, row] of list.entries()) {
      const id = row[ID_COLUMN[type]]!;
      if (id.trim() === '' || id.length > 200) throw format(`${ID_COLUMN[type]} は1〜200文字で指定してください`);
      // 商品は1行が1件。取引は同じ取引番号の行をまとめる
      const key = type === 'product' ? String(index) : id;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return [...groups.values()].map((group) => {
      const first = group[0]!;
      if (group.some((row) => row['更新日時'] !== first['更新日時'])) {
        throw format(`同じ取引の行で更新日時が違います: ${first['取引番号']}`);
      }
      return {
        externalId: first[ID_COLUMN[type]]!,
        sourceUpdatedAt: updatedAt(first['更新日時']!),
        raw: type === 'product' ? first : { rows: group },
      };
    });
  }

  toCanonical(type: RecordType, raw: unknown): CanonicalRecord {
    if (type === 'product') {
      const row = raw as Row;
      if (row['取扱区分'] !== '1' && row['取扱区分'] !== '0') {
        throw new IngestError('INVALID_VALUE', '取扱区分は 1 か 0 で指定してください');
      }
      return {
        type,
        externalId: row['商品番号']!,
        name: row['商品名称']!,
        categoryCode: row['分類コード']!,
        unitCode: row['単位コード']!,
        dailyRate: integer(row['日額']!, '日額'),
        active: row['取扱区分'] === '1',
      };
    }
    const lines = (raw as { rows: Row[] }).rows;
    const first = lines[0]!;
    const differs = HEADER_COLUMNS.find((column) => lines.some((row) => row[column] !== first[column]));
    if (differs) throw format(`同じ取引の行で ${differs} が違います`);
    return {
      type,
      externalId: first['取引番号']!,
      customerCode: first['得意先コード']!,
      customerName: first['得意先名']!,
      statusCode: first['状態区分']!,
      startDate: date(first['開始日']!, '開始日'),
      endDate: date(first['終了日']!, '終了日'),
      lines: lines.map((row) => ({
        lineNo: integer(row['行番号']!, '行番号'),
        productExternalId: row['商品番号']!,
        quantity: integer(row['数量']!, '数量'),
        unitPrice: integer(row['単価']!, '単価'),
      })),
    };
  }
}
