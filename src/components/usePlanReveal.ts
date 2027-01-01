import { useEffect, useState } from 'react'

const HOLD = 420
const SPREAD = 600
const STEP = 90

/** When each term should swap its skeleton for real courses, in ms after "Create plan". */
export const revealTimes = (count: number): number[] => {
  const step = Math.min(STEP, SPREAD / Math.max(1, count))
  return Array.from({ length: count }, (_, i) => HOLD + step * i)
}

/**
 * Hands terms over from skeletons to courses, one after another, each time `run` goes up.
 * The plan itself takes a moment at most. This makes it clear that every term was planned again.
 * Returns how many terms are showing. Everything shows straight away on first load and with reduced motion.
 */
export function usePlanReveal(run: number, count: number): number {
  const [seen, setSeen] = useState(run)
  const [shown, setShown] = useState(Infinity)
  if (run !== seen) {
    setSeen(run)
    setShown(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? Infinity : 0)
  }
  useEffect(() => {
    if (shown !== 0) return
    const timers = revealTimes(count).map((ms, i) => window.setTimeout(() => setShown(i + 1 === count ? Infinity : i + 1), ms))
    return () => timers.forEach(clearTimeout)
    // Runs once per plan. Counting `shown` as it goes up would restart the timers.
  }, [seen])
  return shown
}
