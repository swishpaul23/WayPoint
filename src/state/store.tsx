import { createContext, useContext, useEffect, useMemo, useReducer, type Dispatch, type ReactNode } from 'react'
import type { StudentRecord } from '../../server/record'
import { hasAccounts } from '../account/client'
import { creditsOf, findCourse, SAME_AS } from '../data/catalog'
import { CURRENT_TERM, PROGRAMS, SAMPLE_ATTEMPTS, SAMPLE_MESSAGES, SAMPLE_PROFILE, type Message, type Profile } from '../data/sample'
import { audit, type AuditProgram } from '../engine/audit'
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
  messages: Message[]
  /** False until a signed-in student confirms their details. */
  onboarded: boolean
  appearance: Appearance
  collapsed: boolean
}

export type Action =
  | { type: 'addDraft'; code: string; term: TermId | null }
  | { type: 'moveDraft'; code: string; term: TermId | null }
  | { type: 'removeDraft'; code: string }
  | { type: 'startCoop'; term: TermId }
  | { type: 'endCoop'; term: TermId }
  | { type: 'pickCoopCourse'; term: TermId; course: string | null }
  | { type: 'override'; program: string; code: string; area: string | null }
  | { type: 'send'; text: string }
  | { type: 'profile'; profile: Partial<Profile> }
  | { type: 'record'; profile: Profile; attempts: Attempt[]; messages: Message[]; keepPlan?: boolean }
  | { type: 'appearance'; appearance: Partial<Appearance> }
  | { type: 'collapse'; collapsed: boolean }
  /** What the server holds for the signed-in student. null means they haven't set up yet. */
  | { type: 'hydrate'; name: string; record: StudentRecord | null }
  | { type: 'reset' }

export const BLANK_PROFILE: Profile = { ...SAMPLE_PROFILE, name: '', preferred: '', studentNumber: '', admitted: CURRENT_TERM, graduation: '' }

// The sample student only appears in the demo, never in a real account.
const initial: State = {
  profile: hasAccounts ? BLANK_PROFILE : SAMPLE_PROFILE,
  attempts: hasAccounts ? [] : SAMPLE_ATTEMPTS,
  coop: {},
  overrides: {},
  messages: hasAccounts ? [] : SAMPLE_MESSAGES,
  onboarded: !hasAccounts,
  appearance: { mode: 'system', light: 'red', dark: 'red', contrast: false },
  collapsed: false,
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
    case 'send':
      return {
        ...s,
        messages: [...s.messages, { id: s.messages.length + 1, from: 'me', day: 'Today', text: a.text, meta: 'Saved here only. Chat isn’t connected yet' }],
      }
    case 'profile':
      return { ...s, profile: { ...s.profile, ...a.profile } }
    case 'record':
      return { ...s, profile: a.profile, attempts: a.attempts, messages: a.messages, onboarded: true, ...(!a.keepPlan && { coop: {}, overrides: {} }) }
    case 'hydrate':
      return {
        ...initial, appearance: s.appearance, collapsed: s.collapsed,
        ...(a.record
          ? { ...a.record, profile: { ...BLANK_PROFILE, ...a.record.profile }, onboarded: true }
          : { profile: { ...BLANK_PROFILE, name: a.name } }),
      }
    case 'appearance':
      return { ...s, appearance: { ...s.appearance, ...a.appearance } }
    case 'collapse':
      return { ...s, collapsed: a.collapsed }
    case 'reset':
      return { ...initial, appearance: s.appearance }
  }
}

// In the demo, the record lives in sessionStorage, which the browser clears with the tab.
// With accounts it is only held in memory here and saved through the API (see account/).
// Display settings stay in this browser either way.
const RECORD = 'waypoint.record.v1'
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
  rules: RuleContext
  credits: number
  programs: AuditProgram[]
  upcoming: TermId[]
  nextTerm: TermId
}

type Store = { state: State; dispatch: Dispatch<Action>; derived: Derived }
const StoreContext = createContext<Store | null>(null)

const NEXT = nextTerm(CURRENT_TERM)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, load)

  useEffect(() => {
    const { appearance, collapsed, ...record } = state
    if (!hasAccounts) write(() => sessionStorage, RECORD, record)
    write(() => localStorage, DISPLAY, { appearance, collapsed })
  }, [state])

  const derived = useMemo<Derived>(() => {
    const transferCredits = state.profile.transferCredits ?? 0 // missing in demo data saved before this existed
    const rules = { attempts: state.attempts, sameAs: SAME_AS, transferCredits }
    const end = state.profile.graduation && state.profile.graduation >= NEXT ? state.profile.graduation : nextTerm(nextTerm(nextTerm(NEXT)))
    return {
      rules,
      credits: earnedCredits(state.attempts) + transferCredits,
      programs: PROGRAMS.map((p) => audit(p, rules, state.overrides)),
      upcoming: termRange(NEXT, end),
      nextTerm: NEXT,
    }
  }, [state.attempts, state.overrides, state.profile.graduation, state.profile.transferCredits])

  const store = useMemo(() => ({ state, dispatch, derived }), [state, derived])
  return <StoreContext value={store}>{children}</StoreContext>
}

export function useStore(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore needs a StoreProvider above it')
  return store
}
