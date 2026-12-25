// ERPの形式に依存しない共通の形。コード（category、unit、status）は対応表を通す前の値を持つ。

export type RecordType = 'product' | 'transaction';

export interface CanonicalProduct {
  type: 'product';
  externalId: string;
  name: string;
  categoryCode: string;
  unitCode: string;
  dailyRate: number;
  active: boolean;
}

export interface CanonicalLine {
  lineNo: number;
  productExternalId: string;
  quantity: number;
  unitPrice: number;
}

export interface CanonicalTransaction {
  type: 'transaction';
  externalId: string;
  customerCode: string;
  customerName: string;
  statusCode: string;
  startDate: string;
  endDate: string;
  lines: CanonicalLine[];
}

export type CanonicalRecord = CanonicalProduct | CanonicalTransaction;

export const STANDARD_CODES = {
  category: ['power', 'lifting', 'measurement'],
  unit: ['piece', 'set'],
  status: ['ordered', 'shipped', 'returned', 'canceled'],
} as const;

export type MappingKind = keyof typeof STANDARD_CODES;

/** 取り込めない理由。担当者に表示するため、文言は日本語にする。 */
export class IngestError extends Error {
  constructor(
    readonly code: 'INVALID_FORMAT' | 'INVALID_VALUE' | 'UNKNOWN_CODE' | 'PRODUCT_NOT_FOUND' | 'CONFLICT',
    message: string,
  ) {
    super(message);
  }
}
