import { onMounted, ref, shallowRef } from 'vue'

/** 画面を開いたときと、条件を変えたときの読み込み。後から始めた読み込みの結果だけを使う。 */
export function useLoad<T>(load: () => Promise<T>) {
  const data = shallowRef<T>()
  const error = ref('')
  let latest = 0

  async function reload() {
    const current = ++latest
    try {
      const result = await load()
      if (current !== latest) return
      data.value = result
      error.value = ''
    } catch (e) {
      if (current === latest) error.value = (e as Error).message
    }
  }

  onMounted(reload)
  return { data, error, reload }
}
