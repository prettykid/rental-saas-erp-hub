import type { Envelope, ErpAdapter } from '../../core/erp-adapter.js';
import { IngestError, type CanonicalRecord, type RecordType } from '../../core/model.js';

type Obj = Record<string, unknown>;

const LIST_KEY = { product: 'items', transaction: 'orders' } as const;
const ID_KEY = { product: 'itemCode', transaction: 'orderNo' } as const;
const ISO_WITH_ZONE = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

function object(value: unknown, name: string): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new IngestError('INVALID_FORMAT', `${name} はオブジェクトで指定してください`);
  }
  return value as Obj;
}

function field<T extends 'string' | 'number' | 'boolean'>(source: Obj, key: string, type: T) {
  const value = source[key];
  if (typeof value !== type) throw new IngestError('INVALID_FORMAT', `${key} は ${type} で指定してください`);
  return value as T extends 'string' ? string : T extends 'number' ? number : boolean;
}

function array(source: Obj, key: string): unknown[] {
  const value = source[key];
  if (!Array.isArray(value)) throw new IngestError('INVALID_FORMAT', `${key} は配列で指定してください`);
  return value;
}

/** company-a のERPが送るJSON。 */
export class JsonApiAdapter implements ErpAdapter {
  readonly provider = 'json-api';

  split(type: RecordType, body: unknown): Envelope[] {
    const list = array(object(body, '本文'), LIST_KEY[type]);
    if (list.length === 0) throw new IngestError('INVALID_FORMAT', `${LIST_KEY[type]} が空です`);
    return list.map((value) => {
      const raw = object(value, `${LIST_KEY[type]} の各要素`);
      const externalId = field(raw, ID_KEY[type], 'string');
      if (externalId.trim() === '' || externalId.length > 200) {
        throw new IngestError('INVALID_FORMAT', `${ID_KEY[type]} は1〜200文字で指定してください`);
      }
      const updatedAt = field(raw, 'updatedAt', 'string');
      const date = ISO_WITH_ZONE.exec(updatedAt)?.[1];
      const parsed = new Date(updatedAt);
      const realDate = date !== undefined && new Date(`${date}T00:00:00Z`).toJSON()?.startsWith(date);
      if (!realDate || Number.isNaN(parsed.getTime())) {
        throw new IngestError('INVALID_FORMAT', 'updatedAt はタイムゾーン付きのISO 8601（秒の小数は3桁まで）で指定してください');
      }
      // PostgreSQL は文字列に NUL を保存できないため、受信の時点で断る
      if (JSON.stringify(raw).includes('\\u0000')) {
        throw new IngestError('INVALID_FORMAT', '使用できない文字が含まれています');
      }
      return { externalId, sourceUpdatedAt: parsed, raw };
    });
  }

  toCanonical(type: RecordType, value: unknown): CanonicalRecord {
    const raw = object(value, '受信データ');
    if (type === 'product') {
      return {
        type,
        externalId: field(raw, 'itemCode', 'string'),
        name: field(raw, 'itemName', 'string'),
        categoryCode: field(raw, 'categoryCode', 'string'),
        unitCode: field(raw, 'unitCode', 'string'),
        dailyRate: field(raw, 'dailyRate', 'number'),
        active: field(raw, 'available', 'boolean'),
      };
    }
    const customer = object(raw.customer, 'customer');
    return {
      type,
      externalId: field(raw, 'orderNo', 'string'),
      customerCode: field(customer, 'code', 'string'),
      customerName: field(customer, 'name', 'string'),
      statusCode: field(raw, 'statusCode', 'string'),
      startDate: field(raw, 'rentalStart', 'string'),
      endDate: field(raw, 'rentalEnd', 'string'),
      lines: array(raw, 'lines').map((entry) => {
        const line = object(entry, 'lines の各要素');
        return {
          lineNo: field(line, 'lineNo', 'number'),
          productExternalId: field(line, 'itemCode', 'string'),
          quantity: field(line, 'qty', 'number'),
          unitPrice: field(line, 'unitPrice', 'number'),
        };
      }),
    };
  }
}
