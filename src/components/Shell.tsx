import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAccount } from '../account/Account'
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

const CRUMBS: Record<string, string[]> = {
  '/app': ['Overview'],
  '/app/plan': ['Degree plan'],
  '/app/requirements': ['Degree plan', 'Requirement areas'],
  '/app/courses': ['Course explorer'],
  '/app/courses/all': ['Course explorer', 'All categories'],
  '/app/messages': ['Advisor messages'],
  '/app/profile': ['Profile'],
  '/app/settings': ['Account settings'],
  '/app/appearance': ['Appearance'],
}

export function Shell() {
  const { state, dispatch } = useStore()
  const { status } = useAccount()
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  const crumbs = CRUMBS[pathname] ?? []
  const page = crumbs.at(-1)

  useEffect(() => {
    document.title = page ? `${page} · ${BRAND}` : BRAND
    main.current?.scrollTo(0, 0)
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
    <div className="shell" data-collapsed={state.collapsed}>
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
          <div>{state.profile.program.split(',')[0]}</div>
          <div>{state.profile.graduation ? `Graduating ${termName(state.profile.graduation)}` : 'No graduation term set'}</div>
        </div>
      </aside>
      <div className="frame">
        <header>
          <div className="crumbs">Workspace{crumbs.map((c) => <span key={c}>{c}</span>)}</div>
          <div className="row gap-16">
            <SaveNote />
            <span className="unofficial">Unofficial. Not run by SFU. {status === 'demo' ? 'Sample data.' : 'Sample courses and rules.'}</span>
            <AccountMenu />
          </div>
        </header>
        <main id="main" ref={main} tabIndex={-1}><div className="page" key={pathname}><Outlet /></div></main>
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
