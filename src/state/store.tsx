import { createContext, useContext, useEffect, useMemo, useReducer, type Dispatch, type ReactNode } from 'react'
import type { StudentRecord } from '../../server/record'
import { hasAccounts } from '../account/client'
import { standing } from '../account/programs'
import { creditRules, creditsOf, findCourse, programsFor } from '../data/catalog'
import { CURRENT_TERM, SAMPLE_ADMITTED, SAMPLE_ATTEMPTS, SAMPLE_MESSAGES, SAMPLE_PROFILE, SAMPLE_PROGRAMS, type Message, type Profile } from '../data/sample'
import { auditAll, type AuditProgram, type Program } from '../engine/audit'
import { AUTO_OFF, autoPlan, type AutoSettings, type Plan, type PlanInput } from '../engine/autoplan'
import { credited } from '../engine/credit'
import { earnedCredits } from '../engine/grades'
import type { Context as RuleContext } from '../engine/rules'
import { nextTerm, termRange } from '../engine/terms'
import type { Attempt, TermId } from '../engine/types'

export type SideColor = 'red' | 'charcoal' | 'navy' | 'forest' | 'plum'
export type Appearance = {
  mode: 'light' | 'dark' | 'system'
  light: SideColor
  dark: SideColor
  contrast: boolean
}

type Coop = { course: string | null }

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
  messages: Message[]
  /** False until a signed-in student confirms their details. */
  onboarded: boolean
  appearance: Appearance
  collapsed: boolean
  /** True once SFU's courses and rules are in memory (see data/catalog). */
  catalog: boolean
}

export type Action =
  | { type: 'addDraft'; code: string; term: TermId | null }
  | { type: 'moveDraft'; code: string; term: TermId | null }
  | { type: 'removeDraft'; code: string }
  | { type: 'startCoop'; term: TermId }
  | { type: 'endCoop'; term: TermId }
  | { type: 'pickCoopCourse'; term: TermId; course: string | null }
  | { type: 'override'; program: string; code: string; area: string | null }
  | { type: 'auto'; auto: Partial<AutoSettings> }
  | { type: 'send'; text: string }
  | { type: 'profile'; profile: Partial<Profile> }
  | { type: 'programs'; programs: string[]; admittedTo: Record<string, TermId> }
  | { type: 'catalog'; ready: boolean }
  | { type: 'record'; profile: Profile; programs: string[]; admittedTo: Record<string, TermId>; attempts: Attempt[]; messages: Message[]; keepPlan?: boolean }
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
  messages: hasAccounts ? [] : SAMPLE_MESSAGES,
  onboarded: !hasAccounts,
  appearance: { mode: 'system', light: 'red', dark: 'red', contrast: false },
  collapsed: false,
  catalog: false,
}

export const isDraft = (a: Attempt) => a.state === 'draft'

export function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'addDraft': {
      if (s.attempts.some((x) => isDraft(x) && x.code === a.code))
        return reducer(s, { type: 'moveDraft', code: a.code, term: a.term })
      const course = findCourse(a.code)
      const draft: Attempt = { code: a.code, title: course?.title ?? a.code, credits: creditsOf(a.code), term: a.term, state: 'draft' }
      return { ...s, attempts: [...s.attempts, draft] }
    }
    case 'moveDraft':
      // Auto plan's own courses aren't in the record until the student places one.
      if (a.term && !s.attempts.some((x) => isDraft(x) && x.code === a.code)) return reducer(s, { type: 'addDraft', code: a.code, term: a.term })
      return { ...s, attempts: s.attempts.map((x) => (isDraft(x) && x.code === a.code ? { ...x, term: a.term } : x)) }
    case 'removeDraft':
      return { ...s, attempts: s.attempts.filter((x) => !(isDraft(x) && x.code === a.code)) }
    case 'startCoop':
      // Planned courses go back to Unassigned, so nothing is lost and the student picks the one to keep.
      return {
        ...s,
        coop: { ...s.coop, [a.term]: { course: null } },
        attempts: s.attempts.map((x) => (isDraft(x) && x.term === a.term ? { ...x, term: null } : x)),
      }
    case 'endCoop': {
      const { [a.term]: _, ...coop } = s.coop
      return { ...s, coop }
    }
    case 'pickCoopCourse':
      return { ...s, coop: { ...s.coop, [a.term]: { course: a.course } } }
    case 'override': {
      const { [`${a.program}:${a.code}`]: _, ...rest } = s.overrides
      return { ...s, overrides: a.area ? { ...rest, [`${a.program}:${a.code}`]: a.area } : rest }
    }
    case 'auto':
      return { ...s, auto: { ...s.auto, ...a.auto } }
    case 'send':
      return {
        ...s,
        messages: [...s.messages, { id: s.messages.length + 1, from: 'me', day: 'Today', text: a.text, meta: 'Saved here only. Chat isn’t connected yet' }],
      }
    case 'profile':
      return { ...s, profile: { ...s.profile, ...a.profile } }
    case 'programs':
      // Moves belong to the old program's areas.
      return { ...s, programs: a.programs, admittedTo: a.admittedTo, overrides: Object.fromEntries(Object.entries(s.overrides).filter(([k]) => a.programs.includes(k.split(':')[0]!))) }
    case 'catalog':
      return { ...s, catalog: a.ready }
    case 'record':
      return { ...s, profile: a.profile, programs: a.programs, admittedTo: a.admittedTo, attempts: a.attempts, messages: a.messages, onboarded: true, ...(!a.keepPlan && { coop: {}, overrides: {}, auto: AUTO_OFF }) }
    case 'hydrate':
      return {
        ...initial, appearance: s.appearance, collapsed: s.collapsed, catalog: s.catalog,
        ...(a.record
          ? { ...a.record, programs: a.record.programs ?? [], admittedTo: a.record.admittedTo ?? {}, profile: { ...BLANK_PROFILE, ...a.record.profile }, auto: { ...AUTO_OFF, ...a.record.auto }, onboarded: true }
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

const load = (): State => ({
  ...initial,
  ...(hasAccounts ? {} : read(() => sessionStorage, RECORD)),
  ...read(() => localStorage, DISPLAY),
})

export type Derived = {
  /** null when auto plan is off, or there's no graduation term yet. */
  plan: Plan | null
  /** The record plus auto plan's courses and co-op terms. Use these to show the plan. */
  attempts: Attempt[]
  coop: Record<TermId, Coop>
  /** The student's programs as rules, university ones included. */
  sources: Program[]
  /** `rules` plus stand-ins for choices auto plan left open, for checking what fits in a term. */
  planRules: RuleContext
  rules: RuleContext
  credits: number
  programs: AuditProgram[]
  upcoming: TermId[]
  nextTerm: TermId
}

type Store = { state: State; dispatch: Dispatch<Action>; derived: Derived }
const StoreContext = createContext<Store | null>(null)

const NEXT = nextTerm(CURRENT_TERM)

type Planned = Pick<State, 'attempts' | 'coop' | 'overrides' | 'auto' | 'programs' | 'admittedTo'> & { profile: Pick<Profile, 'graduation' | 'transferCredits' | 'admitted'> }

/** Courses under way or planned are SFU ones, and carry today's labels until SFU publishes that term's. */
const known = (a: Attempt): Attempt => a.state === 'completed' ? a
  : { ...a, atSfu: true, designations: a.designations ?? findCourse(a.code)?.designations ?? [] }

export const rulesOf = ({ attempts, programs, admittedTo, profile }: Pick<Planned, 'attempts' | 'programs' | 'admittedTo' | 'profile'>): RuleContext => ({
  // Saved demo data can be from before this existed.
  attempts: attempts.map(known), transferCredits: profile.transferCredits ?? 0, ...standing({ programs, admittedTo }, profile.admitted), ...creditRules(),
})

export const planInput = (s: Planned): PlanInput => ({
  programs: programsFor(s.programs, s.profile.admitted, s.admittedTo), find: findCourse, overrides: s.overrides, ctx: rulesOf(s),
  pinnedCoop: Object.keys(s.coop), start: NEXT, end: s.profile.graduation || NEXT, summers: s.auto.summers, coops: s.auto.coops,
})

/** The terms ahead and what is in them, with auto plan's part worked out fresh each time. */
export function planOf(s: Planned): Pick<Derived, 'plan' | 'attempts' | 'coop' | 'upcoming'> {
  const { graduation } = s.profile
  const dated = graduation !== '' && graduation >= NEXT
  const upcoming = termRange(NEXT, dated ? graduation : nextTerm(nextTerm(nextTerm(NEXT))))
  if (!s.auto.on || !dated) return { plan: null, attempts: s.attempts, coop: s.coop, upcoming }
  const plan = autoPlan(planInput(s))
  return { plan, attempts: plan.attempts, coop: { ...s.coop, ...Object.fromEntries(plan.autoCoop.map((t) => [t, { course: null }])) }, upcoming }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, load)

  useEffect(() => {
    const { appearance, collapsed, catalog: _, ...record } = state
    if (!hasAccounts) write(() => sessionStorage, RECORD, record)
    write(() => localStorage, DISPLAY, { appearance, collapsed })
  }, [state])

  const { attempts, coop, overrides, auto, programs, admittedTo, catalog } = state
  const { graduation, transferCredits, admitted } = state.profile
  const derived = useMemo<Derived>(() => {
    const planned = planOf({ attempts, coop, overrides, auto, programs, admittedTo, profile: { graduation, transferCredits, admitted } })
    const rules = rulesOf({ attempts: planned.attempts, programs, admittedTo, profile: { graduation, transferCredits, admitted } })
    const sources = programsFor(programs, admitted, admittedTo)
    return {
      ...planned,
      rules, sources,
      planRules: planned.plan ? { ...rules, attempts: [...rules.attempts, ...planned.plan.standIns] } : rules,
      credits: earnedCredits(credited(rules).attempts) + (transferCredits ?? 0),
      programs: auditAll(sources, rules, overrides),
      nextTerm: NEXT,
    }
    // `catalog` isn't read here, but programs and courses come out empty until it's loaded.
  }, [attempts, coop, overrides, auto, programs, admittedTo, graduation, transferCredits, admitted, catalog])

  const store = useMemo(() => ({ state, dispatch, derived }), [state, derived])
  return <StoreContext value={store}>{children}</StoreContext>
}

export function useStore(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore needs a StoreProvider above it')
  return store
}
