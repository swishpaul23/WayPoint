import { useEffect, useRef, useState } from 'react'
import { currentCatalog } from '../data/catalog'
import type { Catalog } from '../../server/catalog'
import type { Checked, Wanted } from './createPlan'
import type { Needs } from './needs'
import type { Planned } from './planning'
import type { Ask } from './planner.worker'

type Waiting = { resolve: (v: never) => void; reject: (e: Error) => void }
let worker: Worker | null = null
let known: Catalog | null = null
let count = 0
const waiting = new Map<number, Waiting>()

function start(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./planner.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data }: MessageEvent<{ id: number; result?: never; error?: string }>) => {
    const mine = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.error !== undefined) mine?.reject(new Error(data.error))
    else mine?.resolve(data.result as never)
  }
  // It didn't load, or crashed. Whoever is waiting hears about it, and the next question starts a new one.
  w.onerror = () => {
    w.terminate()
    worker = known = null
    for (const mine of waiting.values()) mine.reject(new Error('The planner stopped'))
    waiting.clear()
  }
  return (worker = w)
}

function ask<T>(question: Ask): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const w = start()
    const catalog = currentCatalog()
    if (catalog !== known) { w.postMessage({ catalog }); known = catalog }
    const id = ++count
    waiting.set(id, { resolve: resolve as Waiting['resolve'], reject })
    w.postMessage({ id, ask: question })
  })
}

/** Only what planning reads, so a change to anything else doesn't ask again. */
const pick = ({ attempts, coop, overrides, auto, programs, admittedTo, profile: { graduation, transferCredits, admitted } }: Planned): Planned =>
  ({ attempts, coop, overrides, auto, programs, admittedTo, profile: { graduation, transferCredits, admitted } })

export const askPlan = (student: Planned, want: Wanted) => ask<Checked>({ kind: 'check', student: pick(student), want })

/** Keeps the answer to the latest question. While one is being worked out, newer ones wait, and only the last of them is asked. */
function useLatest<T>(key: string | null, question: () => Promise<T>): { value: T | null; fresh: boolean; failed: boolean } {
  const [got, setGot] = useState<{ key: string; value: T | null; failed: boolean } | null>(null)
  const now = useRef({ key, question })
  now.current = { key, question }
  const busy = useRef(false)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => {
    // One loop at a time. A question that arrives while it runs is picked up when the current answer is in.
    if (busy.current) return
    busy.current = true
    void (async () => {
      for (let last: string | null = null; live.current && now.current.key !== null && now.current.key !== last;) {
        const { key: asked, question: q } = now.current
        last = asked
        const next = await q().then((value) => ({ key: asked!, value, failed: false }), () => ({ key: asked!, value: null, failed: true }))
        if (live.current) setGot(next)
      }
      busy.current = false
    })()
  }, [key])
  return { value: got?.value ?? null, fresh: got?.key === key, failed: got?.key === key && !!got?.failed }
}

export const useChecked = (student: Planned, want: Wanted) =>
  useLatest(student.programs.length ? JSON.stringify(want) : null, () => askPlan(student, want))

/** Drafts don't change what a degree needs, so moving one around doesn't count it all again. */
export const useNeeds = (student: Planned) =>
  useLatest<Needs | null>(student.programs.length
    ? JSON.stringify([student.attempts.filter((a) => a.state === 'completed'), student.programs, student.admittedTo, student.profile.transferCredits, student.profile.admitted]) : null,
  () => ask({ kind: 'needs', student: pick(student) }))
