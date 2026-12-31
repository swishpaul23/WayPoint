import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAccount } from '../account/Account'
import { NOT_LISTED, programTitle } from '../data/catalog'
import { BRAND } from '../brand'
import { termName } from '../engine/terms'
import { useStore } from '../state/store'
import { CourseDialog } from './CourseDialog'
import { Icon, type IconName } from './Icon'
import { VoiceGuide } from './VoiceGuide'

type Item = { to: string; label: string; short?: string; icon: IconName; sub?: boolean; end?: boolean }
const NAV: Item[] = [
  { to: '/app', label: 'Overview', icon: 'overview', end: true },
  { to: '/app/plan', label: 'Degree plan', short: 'Plan', icon: 'plan' },
  { to: '/app/requirements', label: 'Requirement areas', short: 'Required', icon: 'graph', sub: true },
  { to: '/app/courses', label: 'Course explorer', short: 'Courses', icon: 'book', end: true },
  { to: '/app/courses/all', label: 'All categories', icon: 'list', sub: true },
  { to: '/app/messages', label: 'Advisor messages', short: 'Advisor', icon: 'chat' },
]

type Crumb = { to: string; label: string }
const PLAN: Crumb = { to: '/app/plan', label: 'Degree plan' }
const COURSES: Crumb = { to: '/app/courses', label: 'Course explorer' }
const TRAILS: Crumb[][] = [
  [{ to: '/app', label: 'Overview' }],
  [PLAN],
  [PLAN, { to: '/app/requirements', label: 'Requirement areas' }],
  [COURSES],
  [COURSES, { to: '/app/courses/all', label: 'All categories' }],
  [{ to: '/app/messages', label: 'Advisor messages' }],
  [{ to: '/app/profile', label: 'Profile' }],
  [{ to: '/app/settings', label: 'Account settings' }],
  [{ to: '/app/appearance', label: 'Appearance' }],
]

/** Where you are, as links. After going back up, the page you came from stays on the end so you can go forward again. */
function Breadcrumbs({ trail }: { trail: Crumb[] }) {
  const { pathname, search } = useLocation()
  const [last, setLast] = useState<Crumb[]>([])
  // Keeps the address you left, so going forward reopens the same tab.
  const here = trail.map((c) => (c === trail.at(-1) ? { ...c, to: pathname + search } : c))
  const wentUp = last.length > here.length && here.every((c, i) => c.label === last[i]!.label)
  const shown = wentUp ? [...here, ...last.slice(here.length)] : here
  const key = shown.map((c) => c.to).join()
  if (key !== last.map((c) => c.to).join()) setLast(shown)
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <ol>
        <li><Link to="/app">Workspace</Link></li>
        {shown.map((c, i) => (
          <li key={c.label}><Link to={c.to} aria-current={i === here.length - 1 ? 'page' : undefined}>{c.label}</Link></li>
        ))}
      </ol>
    </nav>
  )
}

export function Shell() {
  const { state, dispatch } = useStore()
  const { status } = useAccount()
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  /** Reading down the page: the floating buttons step aside until the student scrolls back up. */
  const [away, setAway] = useState(false)
  const lastTop = useRef(0)
  const onScroll = (e: React.UIEvent<HTMLElement>) => {
    const top = e.currentTarget.scrollTop
    if (Math.abs(top - lastTop.current) < 8) return
    setAway(top > lastTop.current && top > 24)
    lastTop.current = top
  }
  const trail = TRAILS.find((t) => t.at(-1)!.to === pathname.replace(/\/$/, '')) ?? []
  const page = trail.at(-1)?.label

  useEffect(() => {
    document.title = page ? `${page} · ${BRAND}` : BRAND
    main.current?.scrollTo(0, 0)
    setAway(false)
  }, [page])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        dispatch({ type: 'collapse', collapsed: !state.collapsed })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state.collapsed, dispatch])

  return (
    <div className="shell" data-collapsed={state.collapsed} data-away={away}>
      <a className="skip" href="#main">Skip to content</a>
      <aside>
        <Link to="/" className="logo"><span className="mark"><Icon name="compass" size={21} /></span><span className="text">{BRAND}</span></Link>
        <div className="aside-label">Student workspace</div>
        <nav aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} title={state.collapsed ? n.label : undefined} className={n.sub ? 'nav sub' : 'nav'}>
              <Icon name={n.icon} /><span className="text">{n.short && <span className="short">{n.short}</span>}<span>{n.label}</span></span>
            </NavLink>
          ))}
        </nav>
        <button type="button" className="nav collapse" aria-label={state.collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title="Ctrl or ⌘ + B" onClick={() => dispatch({ type: 'collapse', collapsed: !state.collapsed })}>
          <Icon name="collapse" /><span className="text">Collapse</span>
        </button>
        <div className="aside-foot">
          <div>{(state.catalog && programTitle(state.programs)) || (state.programs.length ? NOT_LISTED : 'No program chosen')}</div>
          <div>{state.profile.graduation ? `Graduating ${termName(state.profile.graduation)}` : 'No graduation term set'}</div>
        </div>
      </aside>
      <div className="frame">
        <header>
          <Breadcrumbs trail={trail} />
          <div className="row gap-16">
            <SaveNote />
            <span className="unofficial">Unofficial.<span className="long"> Not run by SFU.</span> {status === 'demo' ? 'Sample data.' : 'Check with an advisor.'}</span>
            <AccountMenu />
          </div>
        </header>
        <main id="main" ref={main} tabIndex={-1} onScroll={onScroll}><div className="page" key={pathname}><Outlet /></div></main>
      </div>
      <CourseDialog />
      <VoiceGuide />
    </div>
  )
}

const SAVE_NOTE = { saved: 'Saved', saving: 'Saving…', failed: 'Not saved. Retrying…' }

function SaveNote() {
  const { status, saving } = useAccount()
  if (status === 'demo') return null
  return <span className="save-note" role="status" data-state={saving}>{SAVE_NOTE[saving]}</span>
}

function AccountMenu() {
  const { state } = useStore()
  const { status, signOut } = useAccount()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  return (
    <div className="account" ref={box} onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus() } }}>
      <button type="button" className="account-btn" aria-label="Account menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="user" size={18} /></button>
      {open && (
        <div className="account-menu">
          <div className="account-name">{state.profile.name || 'Your account'}</div>
          {[['profile', 'Profile'], ['settings', 'Account settings'], ['appearance', 'Appearance']].map(([to, label]) => (
            <Link key={to} to={`/app/${to}`} onClick={() => setOpen(false)}>{label}</Link>
          ))}
          {status !== 'demo' && <button type="button" onClick={() => void signOut()}>Sign out</button>}
        </div>
      )}
    </div>
  )
}
