import { badRequest } from './http-error.js';

/** 検索条件。同じ名前を2回指定すると配列になるため、文字列だけを受け付ける。 */
export function optionalText(value: unknown, name: string): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 200 || value.includes('\0')) {
    throw badRequest(`${name} は200文字以内で1つだけ指定してください`);
  }
  return value;
}
