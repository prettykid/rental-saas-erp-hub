export class ApiError extends Error {}

const USER_KEY = 'demo-user-id'
export const storedUserId = () => Number(localStorage.getItem(USER_KEY)) || null
export const storeUserId = (id: number) => localStorage.setItem(USER_KEY, String(id))

export async function request<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const userId = storedUserId()
  const form = options.body instanceof FormData
  let response: Response
  try {
    response = await fetch(`/api/${path}`, {
      method: options.method ?? 'GET',
      headers: {
        // FormData の content-type は、ブラウザーが境界つきで設定する
        ...(options.body !== undefined && !form && { 'content-type': 'application/json' }),
        ...(userId && { 'x-demo-user': String(userId) }),
      },
      body: options.body === undefined ? undefined : form ? (options.body as FormData) : JSON.stringify(options.body),
    })
  } catch {
    throw new ApiError('サーバーに接続できません')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(data?.error?.message ?? `エラーが発生しました（${response.status}）`)
  return data as T
}

/** 値がある条件だけを、URLの検索条件にする。 */
export function query(params: Record<string, string | undefined>) {
  const search = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1])))
  return search.size ? `?${search}` : ''
}
