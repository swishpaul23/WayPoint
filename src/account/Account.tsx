import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import type { StudentRecord } from '../../server/record'
import { useToast } from '../components/Toast'
import { useStore, type State } from '../state/store'
import { setCatalog } from '../data/catalog'
import { ApiError, auth, deleteMe, hasAccounts, loadCatalog, loadMe, saveMe } from './client'
import { createSaver } from './saver'

type Status = 'demo' | 'loading' | 'signed-out' | 'setup' | 'ready' | 'failed'

type Account = {
  status: Status
  /** Why the last sign-in didn't work, in words for the student. */
  problem: string
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  remove: () => Promise<void>
  retry: () => void
  /** Saves now instead of waiting for autosave. Resolves to whether it worked. */
  save: () => Promise<boolean>
  /** Saves, then loads the record again, so courses come back with the labels SFU gave them that term. */
  sync: () => Promise<void>
}

const AccountContext = createContext<Account | null>(null)

export function useAccount(): Account {
  const account = useContext(AccountContext)
  if (!account) throw new Error('useAccount needs an AccountProvider above it')
  return account
}

const recordOf = ({ profile: p, attempts, coop, overrides, auto, programs, admittedTo }: State): StudentRecord => ({
  profile: { name: p.name, preferred: p.preferred, studentNumber: p.studentNumber, admitted: p.admitted, graduation: p.graduation, transferCredits: p.transferCredits },
  attempts, coop, overrides, auto, programs, admittedTo,
})

const NOT_ALLOWED = 'That account can’t be used here. Sign in with a Google account that has a verified email.'
const NOT_SAVED = 'Your changes aren’t saved yet. We’ll keep trying.'
const NOT_FINISHED = 'Google sign-in didn’t finish. Try again.'

/** Signs the student in, loads their record into the store, and saves it as it changes. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const { state, dispatch } = useStore()
  const toast = useToast()
  /** undefined while we're still finding out. */
  const [user, setUser] = useState<string | null | undefined>(undefined)
  const [loaded, setLoaded] = useState<'no' | 'yes' | 'failed'>('no')
  const [attempt, setAttempt] = useState(0)
  const [noCatalog, setNoCatalog] = useState(false)
  const [problem, setProblem] = useState(() => {
    if (!hasAccounts) return ''
    const q = new URLSearchParams(`${location.search}&${location.hash.slice(1)}`)
    return q.has('error') ? NOT_FINISHED : ''
  })

  const reload = useCallback(() => { setLoaded('no'); setAttempt((n) => n + 1) }, [])
  const onSaveError = useRef<(e: unknown) => boolean>(() => false)
  onSaveError.current = (e) => {
    if (!(e instanceof ApiError)) return false
    if (e.status === 409) {
      toast('Your plan was changed in another tab or device, so we loaded the latest version.')
      reload()
      return true
    }
    if (e.status === 401 || e.status === 403) {
      setProblem('You were signed out. Sign in again to carry on.')
      void auth!.signOut({ scope: 'local' })
      return true
    }
    return false
  }
  /** Saving is quiet until it fails. Then it says so once, not on every retry. */
  const warned = useRef(false)
  const [saver] = useState(() => createSaver<StudentRecord>({
    save: saveMe,
    onStatus: (s) => {
      if (s === 'failed' && !warned.current) toast(NOT_SAVED)
      if (s !== 'saving') warned.current = s === 'failed'
    },
    onError: (e) => onSaveError.current(e),
  }))

  useEffect(() => {
    if (state.catalog) return
    let current = true
    setNoCatalog(false)
    loadCatalog().then((c) => { if (current) { setCatalog(c); dispatch({ type: 'catalog', ready: true }) } }, () => { if (current) setNoCatalog(true) })
    return () => { current = false }
  }, [state.catalog, attempt, dispatch])

  useEffect(() => {
    if (!auth) return
    const { data } = auth.onAuthStateChange((_, session) => setUser(session?.user.id ?? null))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!auth || user === undefined) return
    let current = true
    setLoaded('no')
    saver.reset(0, null)
    if (user === null) {
      dispatch({ type: 'reset' })
      return
    }
    loadMe().then(
      (me) => {
        if (!current) return
        saver.reset(me.version, me.record)
        dispatch({ type: 'hydrate', name: me.name, record: me.record })
        setProblem('')
        setLoaded('yes')
      },
      (e: unknown) => {
        if (!current) return
        const status = e instanceof ApiError ? e.status : 0
        if (status === 401 || status === 403) {
          setProblem(status === 403 ? NOT_ALLOWED : NOT_FINISHED)
          void auth!.signOut({ scope: 'local' })
        } else setLoaded('failed')
      },
    )
    return () => { current = false }
  }, [user, attempt, dispatch, saver])

  const live = loaded === 'yes' && state.onboarded
  const { profile, attempts, coop, overrides, auto, programs, admittedTo } = state
  useEffect(() => {
    if (live) saver.change(recordOf({ profile, attempts, coop, overrides, auto, programs, admittedTo } as State))
  }, [live, profile, attempts, coop, overrides, auto, programs, admittedTo, saver])

  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') void saver.flush() }
    const leave = (e: BeforeUnloadEvent) => { if (saver.dirty()) { void saver.flush(); e.preventDefault() } }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('beforeunload', leave)
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('beforeunload', leave) }
  }, [saver])

  const signIn = useCallback(async () => {
    setProblem('')
    const { error } = await auth!.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${location.origin}/start`, queryParams: { prompt: 'select_account' } },
    })
    if (error) setProblem(NOT_FINISHED)
  }, [])

  const signOut = useCallback(async () => {
    if (!(await saver.flush()) && !window.confirm('Your latest changes aren’t saved yet. Sign out anyway and lose them?')) return
    await auth!.signOut({ scope: 'local' })
  }, [saver])

  const save = useCallback(async () => {
    if (!auth) return true
    await new Promise((r) => setTimeout(r)) // lets the change reach the saver first
    const ok = await saver.flush()
    if (!ok) toast(NOT_SAVED)
    return ok
  }, [saver, toast])

  const sync = useCallback(async () => {
    if (auth && await save()) reload()
  }, [save, reload])

  const remove = useCallback(async () => {
    await deleteMe()
    saver.reset(0, null)
    await auth!.signOut({ scope: 'local' })
  }, [saver])

  const status: Status = hasAccounts && user === undefined ? 'loading'
    : hasAccounts && user === null ? 'signed-out'
    : noCatalog ? 'failed'
    : !state.catalog ? 'loading'
    : !hasAccounts ? 'demo'
    : loaded === 'failed' ? 'failed'
    : loaded === 'no' ? 'loading'
    : state.onboarded ? 'ready' : 'setup'

  const account = useMemo(() => ({ status, problem, signIn, signOut, remove, retry: reload, save, sync }), [status, problem, signIn, signOut, remove, reload, save, sync])
  return <AccountContext value={account}>{children}</AccountContext>
}

/** Keeps the app pages behind sign-in. */
export function NeedsAccount({ children }: { children: ReactNode }) {
  const { status } = useAccount()
  if (status === 'signed-out' || status === 'setup') return <Navigate to="/start" replace />
  if (status === 'loading' || status === 'failed') return <Waiting />
  return children
}

export function Waiting() {
  const { status, retry } = useAccount()
  return (
    <div className="waiting">
      {status === 'failed'
        ? <div role="alert"><h1>We couldn’t load your plan</h1><p className="sub">Nothing is lost. Check your connection and try again.</p><button type="button" className="btn" onClick={retry}>Try again</button></div>
        : <p className="sub" role="status">Loading your plan…</p>}
    </div>
  )
}
