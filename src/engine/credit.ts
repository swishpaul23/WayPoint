import { failed, matches } from './grades'
import type { Context } from './rules'
import type { Attempt, Filter } from './types'

/**
 * "Students with credit for A may not take B for further credit", stored under B.
 * It runs one way: CMPT 125 blocks a later CMPT 120, but 120 then 125 is the normal path.
 */
export type NoCredit = {
  blocked_by: Filter
  /** Set when it only applies to one topic or period of the blocking course, which a record doesn't show. */
  only_if?: string
}

export type Blocked = { by: string; only_if?: string }

const LAST = '9999'

/** Attempts that earn no credit because of an earlier course, and which course that was. */
export function blockedCredit({ attempts, noCredit }: Context): Map<Attempt, Blocked> {
  const out = new Map<Attempt, Blocked>()
  if (!noCredit) return out
  const blocks = (first: Attempt, then: Attempt) => first.code !== then.code ? noCredit[then.code]?.find((n) => matches(first, n.blocked_by)) : undefined
  const earning = attempts.filter((a) => !(a.grade && failed(a.grade))).sort((a, b) => ((a.term ?? LAST) < (b.term ?? LAST) ? -1 : (a.term ?? LAST) > (b.term ?? LAST) ? 1 : 0))
  earning.forEach((a, i) => {
    earning.forEach((b, j) => {
      const same = (a.term ?? LAST) === (b.term ?? LAST)
      if (i === j || (j > i && !same)) return
      const rule = blocks(b, a)
      // A course that earned no credit itself can't block another. In one term, a two-way block keeps the first.
      if (!rule || isSure(out.get(b)) || (same && j > i && blocks(a, b))) return
      const seen = out.get(a)
      if (!seen || (seen.only_if && !rule.only_if)) out.set(a, { by: b.code, ...(rule.only_if ? { only_if: rule.only_if } : {}) })
    })
  })
  return out
}

const isSure = (b?: Blocked) => !!b && !b.only_if

/** The record as a degree counts it. Co-op units and certain blocks are taken out, and possible ones are marked for an advisor. */
export function credited(ctx: Context): Context {
  const { noCredit, noDegreeUnits, ...rest } = ctx
  const degree = noDegreeUnits ? ctx.attempts.filter((a) => !noDegreeUnits.includes(a.code)) : ctx.attempts
  const blocked = blockedCredit({ attempts: degree, noCredit })
  return {
    ...rest,
    attempts: degree.filter((a) => !isSure(blocked.get(a))).map((a) => (blocked.has(a) ? { ...a, creditUnsure: true } : a)),
  }
}
