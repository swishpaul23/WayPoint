import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSaver, type SaveStatus } from './saver'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

function setup(save = vi.fn(async (_: string, version: number) => version + 1), onError = () => false) {
  const seen: SaveStatus[] = []
  const saver = createSaver<string>({ save, onStatus: (s) => seen.push(s), onError, delay: 100, retry: 1000 })
  saver.reset(3, 'start')
  return { saver, save, seen }
}

describe('autosave', () => {
  it('sends only the last of several quick changes', async () => {
    const { saver, save, seen } = setup()
    saver.change('a'); saver.change('b')
    await vi.advanceTimersByTimeAsync(100)
    expect(save.mock.calls).toEqual([['b', 3]])
    expect(seen.at(-1)).toBe('saved')
  })
  it('does nothing when the value is what the server has', async () => {
    const { saver, save } = setup()
    saver.change('start')
    saver.change('a'); saver.change('start')
    await vi.advanceTimersByTimeAsync(500)
    expect(save).not.toHaveBeenCalled()
  })
  it('sends a change made during a save afterwards, with the new version', async () => {
    let finish = (_: number) => {}
    const save = vi.fn((_: string, v: number) => (v === 3 ? new Promise<number>((r) => { finish = r }) : Promise.resolve(v + 1)))
    const { saver } = setup(save)
    saver.change('a')
    await vi.advanceTimersByTimeAsync(100)
    saver.change('b')
    await vi.advanceTimersByTimeAsync(500)
    expect(save).toHaveBeenCalledTimes(1)
    finish(4)
    await vi.advanceTimersByTimeAsync(0)
    expect(save.mock.calls).toEqual([['a', 3], ['b', 4]])
  })
  it('saves again when a change is undone while its save is under way', async () => {
    let finish = (_: number) => {}
    const save = vi.fn((_: string, v: number) => (v === 3 ? new Promise<number>((r) => { finish = r }) : Promise.resolve(v + 1)))
    const { saver } = setup(save)
    saver.change('a')
    await vi.advanceTimersByTimeAsync(100)
    saver.change('start')
    finish(4)
    await vi.advanceTimersByTimeAsync(0)
    expect(save.mock.calls.at(-1)).toEqual(['start', 4])
  })
  it('keeps the change and retries after a failure', async () => {
    const save = vi.fn(async (_: string, v: number) => v + 1).mockRejectedValueOnce(new Error('offline'))
    const { saver, seen } = setup(save)
    saver.change('a')
    expect(await saver.flush()).toBe(false)
    expect(seen.at(-1)).toBe('failed')
    expect(saver.dirty()).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(seen.at(-1)).toBe('saved')
    expect(saver.dirty()).toBe(false)
  })
  it('drops a save the app has handled, such as a newer copy elsewhere', async () => {
    const save = vi.fn().mockRejectedValue(new Error('stale'))
    const { saver } = setup(save, () => true)
    saver.change('a')
    await saver.flush()
    await vi.advanceTimersByTimeAsync(5000)
    expect(save).toHaveBeenCalledTimes(1)
  })
  it('ignores a reply that lands after signing out', async () => {
    let finish = (_: number) => {}
    const { saver, save } = setup(vi.fn(() => new Promise<number>((r) => { finish = r })))
    saver.change('a')
    await vi.advanceTimersByTimeAsync(100)
    saver.reset(0, null)
    finish(4)
    await vi.advanceTimersByTimeAsync(0)
    saver.change('b')
    await vi.advanceTimersByTimeAsync(100)
    expect(save.mock.calls.at(-1)).toEqual(['b', 0])
  })
})
