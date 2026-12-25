import type { CanonicalRecord, RecordType } from './model.js';

export const ERP_ADAPTER = Symbol('ERP_ADAPTER');

/** 受信データを1件ずつに分けたもの。原本の保存に必要な項目だけを持つ。 */
export interface Envelope {
  externalId: string;
  sourceUpdatedAt: Date;
  raw: object;
}

export interface ErpAdapter {
  readonly provider: string;
  /** 全件の識別項目が読めない場合は IngestError を投げ、何も保存しない。 */
  split(type: RecordType, body: unknown): Envelope[];
  /** 形式の変換だけを行う。コードの対応と値の検証はコアが行う。 */
  toCanonical(type: RecordType, raw: unknown): CanonicalRecord;
}
