import { expect, it } from 'vitest'
import { revealTimes } from './usePlanReveal'

it('hands over terms in order and never keeps a student waiting', () => {
  for (const count of [1, 3, 7, 18]) {
    const times = revealTimes(count)
    expect(times).toHaveLength(count)
    expect(times).toEqual([...times].sort((a, b) => a - b))
    expect(times.at(-1)!).toBeLessThan(1100)
  }
})
