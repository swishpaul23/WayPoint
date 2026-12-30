import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AddMenu } from '../components/AddMenu'
import { CourseHelp } from '../components/CourseHelp'
import { Icon } from '../components/Icon'
import { useCourse } from '../components/useCourse'
import { EXPLORER, POPULAR } from '../data/catalog'

const SUGGESTIONS = [['CMPT', 'All Computing Science'], ['CMPT 354', 'Database Systems I'], ['MACM', 'All Math and Computing'], ['BUS', 'All Business']] as const

export function Explorer() {
  const [params, setParams] = useSearchParams()
  const { open } = useCourse()
  const [popular, setPopular] = useState(true)
  const query = params.get('q') ?? ''
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const results = words.length ? EXPLORER.filter((c) => words.every((w) => `${c.code} ${c.title}`.toLowerCase().includes(w))) : []
  const search = (q: string) => setParams((p) => { if (q) p.set('q', q); else p.delete('q'); return p }, { replace: true })

  return (
    <>
      <h1>Find your next course</h1>
      <p className="sub">See what Computer Science students search most, or look for something else.</p>
      <Search query={query} onSearch={search} />

      {words.length > 0 && (
        <section className="results" aria-live="polite">
          <div className="row between"><h2>{results.length ? `${results.length} ${results.length === 1 ? 'result' : 'results'}` : `No courses match “${query}”`}</h2><button type="button" className="link" onClick={() => search('')}><Icon name="close" size={12} />Clear</button></div>
          {!results.length && <p className="muted">Try a subject such as CMPT, or browse all categories below. Only sample courses are loaded for now.</p>}
          <div className="tiles">
            {results.map((c) => <button type="button" className="result" key={c.code} onClick={() => open(c.code)}><span className="code">{c.code}</span>{c.title}<small>{c.credits} credits</small></button>)}
          </div>
        </section>
      )}

      <button type="button" className="popular-head" aria-expanded={popular} onClick={() => setPopular(!popular)}><h2>Popular in Computer Science</h2><span className="link">{popular ? 'Hide' : 'Show'}<span className={popular ? 'flip' : ''}><Icon name="chevron" size={13} /></span></span></button>
      {popular && (
        <div className="tiles">
          {POPULAR.map((c, i) => (
            <article className="course-card" key={c.code} style={{ animationDelay: `${i * 35}ms` }}>
              <div className="row between"><span className="code">{c.code}</span><span className="small">#{i + 1} most searched</span></div>
              <h3><button type="button" className="cover" onClick={() => open(c.code)}>{c.title}</button></h3>
              <div className="row between"><span className="small">{c.credits} credits</span><AddMenu course={c} /></div>
            </article>
          ))}
        </div>
      )}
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
  const wide = active || text !== ''
  useEffect(() => { if (document.activeElement !== input.current) setText(query) }, [query])
  useEffect(() => {
    if (!active) return
    const away = (e: PointerEvent) => { if (!form.current?.contains(e.target as Node)) setActive(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [active])
  return (
    <form ref={form} role="search" className="search" data-wide={wide} data-guide="search" onSubmit={(e) => { e.preventDefault(); setActive(false) }}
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
