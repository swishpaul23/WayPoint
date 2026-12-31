import { describe, expect, it } from 'vitest'
import { bandOffset, STRETCH } from './useRubberBand'

describe('rubber band', () => {
  it('stays put without a pull', () => expect(bandOffset(0)).toBeCloseTo(0))
  it('follows the pull both ways', () => expect(bandOffset(-40)).toBeCloseTo(-bandOffset(40)))
  it('gets stiffer and never goes past its limit', () => {
    expect(bandOffset(200) - bandOffset(100)).toBeLessThan(bandOffset(100))
    expect(bandOffset(1e6)).toBeLessThan(STRETCH)
  })
})
