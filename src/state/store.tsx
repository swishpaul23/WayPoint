import { createContext, useContext, useEffect, useMemo, useReducer, type Dispatch, type ReactNode } from 'react'
import type { StudentRecord } from '../../server/record'
import { hasAccounts } from '../account/client'
import { creditsOf, findCourse, programsFor } from '../data/catalog'
import { slotFor } from '../data/suggest'
import { CURRENT_TERM } from '../data/calendar'
import { SAMPLE_ADMITTED, SAMPLE_ATTEMPTS, SAMPLE_PROFILE, SAMPLE_PROGRAMS, type Profile } from '../data/sample'
import { auditAll, type AuditProgram, type Program } from '../engine/audit'
import { AUTO_OFF, type AutoSettings } from '../engine/autoplan'
import { credited } from '../engine/credit'
import { earnedCredits } from '../engine/grades'
import type { Context as RuleContext } from '../engine/rules'
import type { Attempt, TermId } from '../engine/types'
import { isAhead, isDraft, isEnrolledAhead, NEXT, rulesOf, standInsOf, upcomingTerms, type Coop } from './planning'

export * from './planning'

export type SideColor = 'red' | 'charcoal' | 'navy' | 'forest' | 'plum'
export type Appearance = {
  mode: 'light' | 'dark' | 'system'
  light: SideColor
  dark: SideColor
  contrast: boolean
}


export type State = {
  profile: Profile
  attempts: Attempt[]
  coop: Record<TermId, Coop>
  /** "programId:course" to the area the student moved it to. */
  overrides: Record<string, string>
  auto: AutoSettings
  /** Codes of the student's programs. Empty until they choose. Just `sfu-major` when theirs isn't in the catalog. */
  programs: string[]
  /** When they got into a faculty or program, by its code. */
  admittedTo: Record<string, TermId>
  /** False until a signed-in student confirms their details. */
  onboarded: boolean
  appearance: Appearance
  collapsed: boolean
  /** True once SFU's courses and rules are in memory (see data/catalog). */
  catalog: boolean
}

export type Action =
  /** `slot` is the open choice it answers. Without one, the closest match is used up. */
  | { type: 'addDraft'; code: string; term: TermId | null; slot?: string }
  | { type: 'moveDraft'; code: string; term: TermId | null }
  /** Moves a course or an open choice, and sets the order of everything in the term it lands in. */
  | { type: 'moveItem'; id: string; term: TermId | null; order: string[] }
  | { type: 'removeSlot'; code: string }
  /** A plan the student asked for, or the one before it when they undo. */
  | { type: 'plan'; attempts: Attempt[]; coop: Record<TermId, Coop>; auto: AutoSettings; graduation: TermId | '' }
  | { type: 'removeDraft'; code: string }
  /** The student did, or didn't, enrol in a course planned for this term or the next. */
  | { type: 'enrol'; code: string; on: boolean }
  | { type: 'startCoop'; term: TermId }
  | { type: 'endCoop'; term: TermId }
  | { type: 'pickCoopCourse'; term: TermId; course: string | null }
  | { type: 'override'; program: string; code: string; area: string | null }
  | { type: 'auto'; auto: Partial<AutoSettings> }
  | { type: 'profile'; profile: Partial<Profile> }
  | { type: 'programs'; programs: string[]; admittedTo: Record<string, TermId> }
  | { type: 'catalog'; ready: boolean }
  | { type: 'record'; profile: Profile; programs: string[]; admittedTo: Record<string, TermId>; attempts: Attempt[]; keepPlan?: boolean }
  | { type: 'appearance'; appearance: Partial<Appearance> }
  | { type: 'collapse'; collapsed: boolean }
  /** What the server holds for the signed-in student. null means they haven't set up yet. */
  | { type: 'hydrate'; name: string; record: StudentRecord | null }
  | { type: 'reset' }

export const BLANK_PROFILE: Profile = { ...SAMPLE_PROFILE, name: '', preferred: '', studentNumber: '', admitted: CURRENT_TERM, graduation: '' }

// The sample student only appears in the demo, never in a real account.
export const initial: State = {
  profile: hasAccounts ? BLANK_PROFILE : SAMPLE_PROFILE,
  attempts: hasAccounts ? [] : SAMPLE_ATTEMPTS,
  coop: {},
  overrides: {},
  auto: AUTO_OFF,
  programs: hasAccounts ? [] : SAMPLE_PROGRAMS,
  admittedTo: hasAccounts ? {} : SAMPLE_ADMITTED,
  onboarded: !hasAccounts,
  appearance: { mode: 'system', light: 'red', dark: 'red', contrast: false },
  collapsed: false,
  catalog: false,
}

/** Open choices share a list with courses, so their ids are marked. */
export const slotId = (code: string) => `#${code}`

/** What the student touches is theirs, and stays when they make another plan. */
const own = (auto: AutoSettings, code: string): AutoSettings => (auto.added.includes(code) ? { ...auto, added: auto.added.filter((c) => c !== code) } : auto)
const ownCoop = (auto: AutoSettings, term: TermId): AutoSettings => (auto.coopTerms.includes(term) ? { ...auto, coopTerms: auto.coopTerms.filter((t) => t !== term) } : auto)

/** Fills in what older saves don't have, and drops choices from when they could wait outside a term. */
const savedAuto = (auto?: Partial<AutoSettings>): AutoSettings => ({ ...AUTO_OFF, ...auto, slots: (auto?.slots ?? []).filter((x) => x.term) })

/** Open choices once a term becomes co-op: its own move to the next term with room. One with no room anywhere goes, and the next plan brings it back. */
export function choicesAfterCoop(s: State, coopTerm: TermId): AutoSettings['slots'] {
  const open = upcomingTerms(s.profile.graduation).filter((t) => t > coopTerm && !s.coop[t] && (s.auto.summers || !t.endsWith('-4')))
  const load = new Map(open.map((t) => [t, [...s.attempts.filter(isAhead), ...s.auto.slots].filter((x) => x.term === t).reduce((n, x) => n + x.credits, 0)]))
  return s.auto.slots.flatMap((x) => {
    if (x.term !== coopTerm) return [x]
    const term = open.find((t) => load.get(t)! + x.credits <= s.auto.load)
    if (!term) return []
    load.set(term, load.get(term)! + x.credits)
    return [{ ...x, term }]
  })
}

export function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'addDraft': {
      if (s.attempts.some((x) => isEnrolledAhead(x) && x.code === a.code)) return s
      if (s.attempts.some((x) => isDraft(x) && x.code === a.code))
        return reducer(s, { type: 'moveDraft', code: a.code, term: a.term })
      const course = findCourse(a.code)
      const draft: Attempt = { code: a.code, title: course?.title ?? a.code, credits: creditsOf(a.code), term: a.term, state: 'draft' }
      const slot = a.slot ? s.auto.slots.find((x) => x.code === a.slot) : slotFor(a.code, a.term, s.auto.slots, programsFor(s.programs, s.profile.admitted, s.admittedTo))
      const auto = slot ? { ...s.auto, slots: s.auto.slots.filter((x) => x !== slot), order: s.auto.order.map((id) => (id === slotId(slot.code) ? a.code : id)) } : s.auto
      return { ...s, auto, attempts: [...s.attempts, draft] }
    }
    case 'moveDraft':
      return { ...s, auto: own(s.auto, a.code), attempts: s.attempts.map((x) => (isDraft(x) && x.code === a.code ? { ...x, term: a.term } : x)) }
    case 'moveItem': {
      const auto = { ...s.auto, order: [...s.auto.order.filter((id) => !a.order.includes(id)), ...a.order] }
      if (a.id.startsWith('#')) {
        const { term } = a
        return term ? { ...s, auto: { ...auto, slots: auto.slots.map((x) => (slotId(x.code) === a.id ? { ...x, term } : x)) } } : s
      }
      return reducer({ ...s, auto }, { type: 'moveDraft', code: a.id, term: a.term })
    }
    case 'removeSlot':
      return { ...s, auto: { ...s.auto, slots: s.auto.slots.filter((x) => x.code !== a.code) } }
    case 'plan':
      return { ...s, attempts: a.attempts, coop: a.coop, auto: a.auto, profile: { ...s.profile, graduation: a.graduation } }
    case 'enrol': {
      const is = (x: Attempt) => x.code === a.code && (x.term === NEXT || x.term === CURRENT_TERM) && x.state === (a.on ? 'draft' : 'enrolled')
      if (!s.attempts.some(is)) return s
      return { ...s, auto: own(s.auto, a.code), attempts: s.attempts.map((x) => (is(x) ? { ...x, state: a.on ? 'enrolled' : 'draft' } : x)) }
    }
    case 'removeDraft':
      return { ...s, auto: own(s.auto, a.code), attempts: s.attempts.filter((x) => !(isDraft(x) && x.code === a.code)) }
    case 'startCoop':
      // Planned courses go back to Unassigned, so nothing is lost and the student picks the one to keep.
      return {
        ...s,
        coop: { ...s.coop, [a.term]: { course: null } },
        auto: { ...ownCoop(s.auto, a.term), slots: choicesAfterCoop(s, a.term) },
        attempts: s.attempts.map((x) => (isDraft(x) && x.term === a.term ? { ...x, term: null } : x)),
      }
    case 'endCoop': {
      const { [a.term]: _, ...coop } = s.coop
      return { ...s, coop, auto: ownCoop(s.auto, a.term) }
    }
    case 'pickCoopCourse':
      return { ...s, auto: ownCoop(s.auto, a.term), coop: { ...s.coop, [a.term]: { course: a.course } } }
    case 'override': {
      const { [`${a.program}:${a.code}`]: _, ...rest } = s.overrides
      return { ...s, overrides: a.area ? { ...rest, [`${a.program}:${a.code}`]: a.area } : rest }
    }
    case 'auto':
      return { ...s, auto: { ...s.auto, ...a.auto } }
    case 'profile':
      return { ...s, profile: { ...s.profile, ...a.profile } }
    case 'programs':
      // Moves belong to the old program's areas.
      return { ...s, programs: a.programs, admittedTo: a.admittedTo, overrides: Object.fromEntries(Object.entries(s.overrides).filter(([k]) => a.programs.includes(k.split(':')[0]!))) }
    case 'catalog':
      return { ...s, catalog: a.ready }
    case 'record':
      return { ...s, profile: a.profile, programs: a.programs, admittedTo: a.admittedTo, attempts: a.attempts, onboarded: true, ...(!a.keepPlan && { coop: {}, overrides: {}, auto: AUTO_OFF }) }
    case 'hydrate':
      return {
        ...initial, appearance: s.appearance, collapsed: s.collapsed, catalog: s.catalog,
        ...(a.record
          ? { ...a.record, programs: a.record.programs ?? [], admittedTo: a.record.admittedTo ?? {}, profile: { ...BLANK_PROFILE, ...a.record.profile }, auto: savedAuto(a.record.auto), onboarded: true }
          : { profile: { ...BLANK_PROFILE, name: a.name } }),
      }
    case 'appearance':
      return { ...s, appearance: { ...s.appearance, ...a.appearance } }
    case 'collapse':
      return { ...s, collapsed: a.collapsed }
    case 'reset':
      return { ...initial, appearance: s.appearance, catalog: s.catalog }
  }
}

// In the demo, the record lives in sessionStorage, which the browser clears with the tab.
// With accounts it is only held in memory here and saved through the API (see account/).
// Display settings stay in this browser either way.
const RECORD = 'waypoint.record.v2' // v1 held a made-up program
const DISPLAY = 'waypoint.display.v1'

function read(area: () => Storage, key: string): Partial<State> {
  try {
    return JSON.parse(area().getItem(key) ?? '{}') as Partial<State>
  } catch {
    return {}
  }
}

function write(area: () => Storage, key: string, value: Partial<State>) {
  try {
    area().setItem(key, JSON.stringify(value))
  } catch {
    // Storage can be blocked or full. The app keeps working in memory.
  }
}

const load = (): State => {
  const saved: State = { ...initial, ...(hasAccounts ? {} : read(() => sessionStorage, RECORD)), ...read(() => localStorage, DISPLAY) }
  // Saved before plans were kept.
  return { ...saved, auto: savedAuto(saved.auto) }
}

export type Derived = {
  /** The student's programs as rules, university ones included. */
  sources: Program[]
  /** `rules` plus stand-ins for choices still open, for checking what fits in a term. */
  planRules: RuleContext
  rules: RuleContext
  credits: number
  programs: AuditProgram[]
  upcoming: TermId[]
  nextTerm: TermId
}

type Store = { state: State; dispatch: Dispatch<Action>; derived: Derived }
const StoreContext = createContext<Store | null>(null)





export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, load)

  useEffect(() => {
    const { appearance, collapsed, catalog: _, ...record } = state
    if (!hasAccounts) write(() => sessionStorage, RECORD, record)
    write(() => localStorage, DISPLAY, { appearance, collapsed })
  }, [state])

  const { attempts, overrides, auto, programs, admittedTo, catalog } = state
  const { graduation, transferCredits, admitted } = state.profile
  const derived = useMemo<Derived>(() => {
    const rules = rulesOf({ attempts, programs, admittedTo, profile: { graduation, transferCredits, admitted } })
    const sources = programsFor(programs, admitted, admittedTo)
    return {
      upcoming: upcomingTerms(graduation),
      rules, sources,
      // For what comes after it, a course enrolled for the coming term is as good as planned.
      planRules: { ...rules, attempts: [...rules.attempts.map((a) => (isEnrolledAhead(a) ? { ...a, state: 'draft' as const } : a)), ...standInsOf(auto.slots)] },
      credits: earnedCredits(credited(rules).attempts) + (transferCredits ?? 0),
      programs: auditAll(sources, rules, overrides),
      nextTerm: NEXT,
    }
    // `catalog` isn't read here, but programs and courses come out empty until it's loaded.
  }, [attempts, overrides, auto.slots, programs, admittedTo, graduation, transferCredits, admitted, catalog])

  const store = useMemo(() => ({ state, dispatch, derived }), [state, derived])
  return <StoreContext value={store}>{children}</StoreContext>
}

export function useStore(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore needs a StoreProvider above it')
  return store
}
