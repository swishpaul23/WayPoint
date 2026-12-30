import { useEffect, useState } from 'react'

const HOLD = 280
const SPREAD = 480
const STEP = 80

/** When each term should swap its skeleton for real courses, in ms after the plan changed. */
export const revealTimes = (count: number): number[] => {
  const step = Math.min(STEP, SPREAD / Math.max(1, count))
  return Array.from({ length: count }, (_, i) => HOLD + step * i)
}

/**
 * Hands terms over from skeletons to courses, one after another, each time `plan` changes.
 * The plan itself takes milliseconds. This only makes it clear that every term was planned again.
 * Returns how many terms are showing. Everything shows straight away on first load and with reduced motion.
 */
export function usePlanReveal(plan: string, count: number, on: boolean): number {
  const [seen, setSeen] = useState(plan)
  const [shown, setShown] = useState(Infinity)
  if (plan !== seen) {
    setSeen(plan)
    setShown(on && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Infinity)
  }
  useEffect(() => {
    if (shown !== 0) return
    const timers = revealTimes(count).map((ms, i) => window.setTimeout(() => setShown(i + 1 === count ? Infinity : i + 1), ms))
    return () => timers.forEach(clearTimeout)
    // Runs once per plan. Counting `shown` as it goes up would restart the timers.
  }, [seen])
  return shown
}
