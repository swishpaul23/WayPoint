import { createContext, useContext, useEffect, useMemo, useReducer, type Dispatch, type ReactNode } from 'react'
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
  | { type: 'record'; profile: Profile; attempts: Attempt[]; messages: Message[] }
  | { type: 'appearance'; appearance: Partial<Appearance> }
  | { type: 'collapse'; collapsed: boolean }
  | { type: 'reset' }

const initial: State = {
  profile: SAMPLE_PROFILE,
  attempts: SAMPLE_ATTEMPTS,
  coop: {},
  overrides: {},
  messages: SAMPLE_MESSAGES,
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
      return { ...s, profile: a.profile, attempts: a.attempts, messages: a.messages, coop: {}, overrides: {} }
    case 'appearance':
      return { ...s, appearance: { ...s.appearance, ...a.appearance } }
    case 'collapse':
      return { ...s, collapsed: a.collapsed }
    case 'reset':
      return { ...initial, appearance: s.appearance }
  }
}

// Student details and grades live in sessionStorage, which the browser clears with the tab.
// Only display settings outlast it. Nothing here is logged or sent anywhere.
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
  ...read(() => sessionStorage, RECORD),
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
    write(() => sessionStorage, RECORD, record)
    write(() => localStorage, DISPLAY, { appearance, collapsed })
  }, [state])

  const derived = useMemo<Derived>(() => {
    const rules = { attempts: state.attempts, sameAs: SAME_AS }
    const end = state.profile.graduation && state.profile.graduation >= NEXT ? state.profile.graduation : nextTerm(nextTerm(nextTerm(NEXT)))
    return {
      rules,
      credits: earnedCredits(state.attempts),
      programs: PROGRAMS.map((p) => audit(p, rules, state.overrides)),
      upcoming: termRange(NEXT, end),
      nextTerm: NEXT,
    }
  }, [state.attempts, state.overrides, state.profile.graduation])

  const store = useMemo(() => ({ state, dispatch, derived }), [state, derived])
  return <StoreContext value={store}>{children}</StoreContext>
}

export function useStore(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore needs a StoreProvider above it')
  return store
}
