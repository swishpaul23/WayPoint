import { useEffect, useRef, useState } from 'react'

/** Long enough for the panel to shrink before the page has real work to do. */
const SHRINK = 360
/** The least time terms spend as skeletons, so they don't just flicker. */
const LEAST = 900
const STEP = 70
const FINISH = 320

const wait = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms))

export type Creating = 'idle' | 'working' | 'finishing'

/**
 * Runs "Create plan": skeletons and a progress bar at once, then the new plan goes in underneath, then terms are handed
 * over one by one. `ready` is how many are showing. With reduced motion there's nothing to wait for but the plan.
 */
export function useCreate(terms: number) {
  const [phase, setPhase] = useState<Creating>('idle')
  const [ready, setReady] = useState(Infinity)
  const [run, setRun] = useState(0)
  const count = useRef(terms)
  count.current = terms
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])

  const create = async <T,>(plan: Promise<T>, apply: (plan: T) => void, failed: () => void) => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const began = performance.now()
    setPhase('working')
    setReady(0)
    try {
      const [made] = await Promise.all([plan, wait(still ? 0 : SHRINK)])
      if (!live.current) return
      apply(made)
      setRun((n) => n + 1)
      if (!still) {
        await wait(Math.max(120, LEAST - (performance.now() - began)))
        setPhase('finishing')
        for (let i = 1; i < count.current && live.current; i++) { setReady(i); await wait(STEP) }
        setReady(Infinity)
        await wait(FINISH)
      }
    } catch {
      if (live.current) failed()
    }
    if (live.current) { setReady(Infinity); setPhase('idle') }
  }
  return { phase, ready, run, create }
}
