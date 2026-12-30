export type SaveStatus = 'saved' | 'saving' | 'failed'

type Options<T> = {
  save: (value: T, version: number) => Promise<number>
  onStatus: (status: SaveStatus) => void
  /** Returns true when it has dealt with the error, so the save is dropped instead of retried. */
  onError: (error: unknown) => boolean
  delay?: number
  retry?: number
}

/** Saves the latest value shortly after it changes, one request at a time, and retries failures. */
export function createSaver<T>({ save, onStatus, onError, delay = 800, retry = 5000 }: Options<T>) {
  let version = 0
  let saved: string | null = null
  let next: { value: T; text: string } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | null = null
  let run = 0

  const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => void flush(), ms) }

  async function send(id: number) {
    while (next && id === run) {
      const sending = next
      onStatus('saving')
      try {
        const v = await save(sending.value, version)
        if (id !== run) return
        version = v
        saved = sending.text
        if (next === sending) next = null
      } catch (e) {
        if (id !== run) return
        if (onError(e)) { next = null; return }
        onStatus('failed')
        later(retry)
        return
      }
    }
    if (id === run) onStatus('saved')
  }

  /** Saves now. Resolves to whether everything is saved. */
  async function flush(): Promise<boolean> {
    clearTimeout(timer)
    if (!running && next) {
      const mine: Promise<void> = send(run).finally(() => { if (running === mine) running = null })
      running = mine
    }
    await running
    return !next
  }

  return {
    flush,
    dirty: () => next !== null,
    /** Starts over from what the server holds. */
    reset(v: number, value: T | null) {
      run++
      running = null
      clearTimeout(timer)
      version = v
      saved = value && JSON.stringify(value)
      next = null
      onStatus('saved')
    },
    change(value: T) {
      const text = JSON.stringify(value)
      if (text === (next?.text ?? saved)) return
      if (text === saved && !running) { next = null; clearTimeout(timer); onStatus('saved'); return }
      next = { value, text }
      onStatus('saving')
      if (!running) later(delay)
    },
  }
}
