import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AddMenu } from '../components/AddMenu'
import { CourseHelp } from '../components/CourseHelp'
import { Icon } from '../components/Icon'
import { useCourse } from '../components/useCourse'
import { CATALOG, findCourse } from '../data/catalog'
import type { AuditArea } from '../engine/audit'
import { checkPlacement } from '../engine/rules'
import { termName } from '../engine/terms'
import { useStore } from '../state/store'

const MOST = 30
const SUGGESTIONS = [['CMPT', 'All Computing Science'], ['CMPT 354', 'Database Systems I'], ['MACM', 'All Math and Computing'], ['BUS', 'All Business']] as const

export function Explorer() {
  const [params, setParams] = useSearchParams()
  const { open } = useCourse()
  const { derived } = useStore()
  const [popular, setPopular] = useState(true)
  const query = params.get('q') ?? ''
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const results = words.length ? CATALOG.filter((c) => words.every((w) => `${c.code} ${c.title}`.toLowerCase().includes(w))) : []
  // Required courses that aren't taken or planned, and whose prerequisites will be met by next term.
  const needed = [...new Set(derived.programs.flatMap((p) => p.areas.flatMap(function codes(a: AuditArea): string[] {
    return a.children.length ? a.children.flatMap(codes) : a.courses.filter((c) => c.status === 'missing' || c.status === 'low_grade').map((c) => c.code)
  })))].flatMap((code) => findCourse(code) ?? []).filter((c) => checkPlacement(c, derived.nextTerm, derived.rules).light !== 'red').slice(0, 6)
  const search = (q: string) => setParams((p) => { if (q) p.set('q', q); else p.delete('q'); return p }, { replace: true })

  return (
    <>
      <h1>Find your next course</h1>
      <p className="sub">Search SFU’s undergraduate courses, or start with what your program still needs.</p>
      <Search query={query} onSearch={search} />

      {words.length > 0 && (
        <section className="results" aria-live="polite">
          <div className="row between"><h2>{results.length ? `${results.length} ${results.length === 1 ? 'result' : 'results'}` : `No courses match “${query}”`}</h2><button type="button" className="link" onClick={() => search('')}><Icon name="close" size={12} />Clear</button></div>
          {!results.length && <p className="muted">Try a subject such as CMPT, or browse all categories below.</p>}
          <div className="tiles">
            {results.slice(0, MOST).map((c) => <button type="button" className="result" key={c.code} onClick={() => open(c.code)}><span className="code">{c.code}</span>{c.title}<small>{c.credits} credits</small></button>)}
          </div>
          {results.length > MOST && <p className="muted">Showing the first {MOST}. Add another word to narrow it down.</p>}
        </section>
      )}

      {needed.length > 0 && <><button type="button" className="popular-head" aria-expanded={popular} onClick={() => setPopular(!popular)}><h2>You could take these in {termName(derived.nextTerm)}</h2><span className="link">{popular ? 'Hide' : 'Show'}<span className={popular ? 'flip' : ''}><Icon name="chevron" size={13} /></span></span></button>
      {popular && (
        <div className="tiles">
          {needed.map((c, i) => (
            <article className="course-card" key={c.code} style={{ animationDelay: `${i * 35}ms` }}>
              <div className="row between"><span className="code">{c.code}</span><span className="small">Required</span></div>
              <h3><button type="button" className="cover" onClick={() => open(c.code)}>{c.title}</button></h3>
              <div className="row between"><span className="small">{c.credits} credits</span><AddMenu course={c} /></div>
            </article>
          ))}
        </div>
      )}</>}
      <Link className="all-link" to="/app/courses/all">All categories<span>Browse A–Z<Icon name="arrow" size={13} /></span></Link>
      <CourseHelp />
    </>
  )
}

function Search({ query, onSearch }: { query: string; onSearch: (q: string) => void }) {
  const [active, setActive] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLInputElement>(null)
  // Typed text is kept here because URL updates are deferred and would drop fast keystrokes.
  const [text, setText] = useState(query)
  useEffect(() => { if (document.activeElement !== input.current) setText(query) }, [query])
  useEffect(() => {
    if (!active) return
    const away = (e: PointerEvent) => { if (!form.current?.contains(e.target as Node)) setActive(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [active])
  return (
    // A round button until it's used. It stays open while there is text, so the search is never hidden.
    <form ref={form} role="search" className="search" data-wide={active || text !== ''} data-guide="search" onSubmit={(e) => { e.preventDefault(); setActive(false) }}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setActive(false) }}
      onKeyDown={(e) => { if (e.key === 'Escape') { setActive(false); input.current?.blur() } }}>
      <button type="button" className="search-btn" aria-label="Search courses" onClick={() => { setActive(true); input.current?.focus() }}><Icon name="search" /></button>
      <input ref={input} type="search" aria-label="Search by course code or title" placeholder="Search by course code or title" value={text} onFocus={() => setActive(true)} onChange={(e) => { setText(e.target.value); onSearch(e.target.value) }} />
      {active && !text && (
        <div className="suggest"><div className="menu-title">Try a search</div>
          {SUGGESTIONS.map(([q, note]) => <button type="button" key={q} onClick={() => { setText(q); onSearch(q); setActive(false) }}>{q}<span className="muted">{note}</span></button>)}
        </div>
      )}
    </form>
  )
}
