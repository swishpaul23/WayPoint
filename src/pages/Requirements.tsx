import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AddMenu } from '../components/AddMenu'
import { AreaTile } from '../components/AreaTile'
import { Glide } from '../components/Glide'
import { Icon } from '../components/Icon'
import { RequirementGraph } from '../components/RequirementGraph'
import { areaStatus, STATUS } from '../components/status'
import { useCourse } from '../components/useCourse'
import { CATALOG, creditsOf, findCourse, programTitle } from '../data/catalog'
import { DEGREE_CREDITS, GRAD_GPA } from '../data/sample'
import { leavesOf, stillToChoose, tally, unfinished, type AuditArea, type AuditCourse } from '../engine/audit'
import { gpa, gradeNeeded, levelOf, matches, POINTS } from '../engine/grades'
import { blockedBy, minGradeIn } from '../engine/rules'
import { termName } from '../engine/terms'
import type { Attempt, Filter, Grade } from '../engine/types'
import { useStore } from '../state/store'

const VIEWS = [['graph', 'Graph'], ['list', 'Checklist'], ['grades', 'Grades']] as const

export function Requirements() {
  const { state, derived } = useStore()
  const [params, setParams] = useSearchParams()
  // The graph needs width, so phones start on the checklist.
  const asked = VIEWS.find(([id]) => id === params.get('view'))?.[0]
  const view = asked ?? (window.innerWidth < 760 ? 'list' : 'graph')
  if (!derived.programs.length) return (
    <>
      <h1>Requirement areas</h1>
      <p className="sub">Choose your program and we’ll check your courses against SFU’s calendar.</p>
      <Link className="btn" to="/app/profile">Choose my program</Link>
    </>
  )
  const calendar = derived.programs[0]!.calendarTerm
  const listed = programTitle(state.programs)
  /** A major or concentration on a different calendar from the degree rules. */
  const own = derived.programs.filter((p) => p.calendarTerm !== calendar && !p.id.endsWith(':wqb'))
  /** We don't know when they declared it, and more than one version could be theirs. */
  const unsure = derived.sources.filter((p) => p.maybe)
  const unlabelled = state.attempts.filter((a) => a.state === 'completed' && a.atSfu !== false && !a.designations).length

  return (
    <>
      <div className="row between wrap gap-16 top">
        <div>
          <h1>Requirement areas</h1>
          <p className="sub">
            {listed || 'SFU’s general degree rules'}, checked against SFU’s {own.length ? 'calendars' : `${termName(calendar)} calendar`}. Not approved by SFU.{' '}
            {own.length > 0 && `${own.map((p) => `${p.name}: ${termName(p.calendarTerm)} rules`).join('. ')}. The degree rules are from ${termName(calendar)}. `}
            {state.profile.admitted !== calendar && `You were admitted in ${termName(state.profile.admitted)}, so SFU may hold you to ${own.length ? 'older degree rules' : 'an older calendar'}. Check differences with an advisor.`}
          </p>
          {unsure.length > 0 && <p className="sub"><b>When did you declare?</b> SFU has changed the rules for {unsure.map((p) => p.name).join(' and ')}, so some areas say to ask an advisor. <Link to="/app/profile">Set the term in Profile</Link></p>}
          {!listed && <p className="sub"><b>Your major isn’t checked yet.</b> We don’t have its requirements.</p>}
          {unlabelled > 0 && <p className="sub">We don’t have SFU’s writing, quantitative and breadth labels for {unlabelled} of your past courses yet, so those areas may show as not done when they are.</p>}
        </div>
        <Glide className="quiet" label="View" options={VIEWS} value={view} onChange={(id) => setParams({ view: id }, { replace: true })} />
      </div>
      <div key={view} className="view" data-guide="requirements">
        {view === 'list' ? <Checklist /> : view === 'grades' ? <Grades /> : <Graph />}
      </div>
    </>
  )
}

/** One program at a time: a whole degree is too many labels for one picture. */
function Graph() {
  const { derived } = useStore()
  const programs = derived.programs
  const [picked, setPicked] = useState<string>()
  const shown = programs.find((p) => p.id === picked) ?? programs.find((p) => !p.id.startsWith('sfu-')) ?? programs[0]!
  return (
    <>
      {programs.length > 1 && <label className="graph-pick">Show<select value={shown.id} onChange={(e) => setPicked(e.target.value)}>{programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      <RequirementGraph key={shown.id} programs={[shown]} />
    </>
  )
}

function Checklist() {
  const { derived } = useStore()
  return (
    <div className="checklist">
      {derived.programs.map((p) => (
        <section key={p.id}>
          <div className="row between program-head"><h2>{p.name}</h2><span className="muted">{tally(p.areas).done} of {tally(p.areas).total} done</span></div>
          {p.areas.map((a) => a.children.length
            ? <div key={a.id}><h3 className="label">{a.name}</h3>{a.children.map((c) => <Area key={c.id} program={p.id} area={c} />)}</div>
            : <Area key={a.id} program={p.id} area={a} />)}
        </section>
      ))}
    </div>
  )
}

function Area({ program, area }: { program: string; area: AuditArea }) {
  const askAdvisor = useAskAdvisor()
  const { derived } = useStore()
  const [tile, setTile] = useState(false)
  const chosen = derived.sources.filter((p) => area.declares?.includes(p.id))
  const left = stillToChoose(area, creditsOf)
  return (
    <details className="area" open={area.status !== 'met'}>
      <summary><span className="chev"><Icon name="chevron" /></span><span className="grow">{area.name}{unfinished(area) && <span className="muted small"> Credits done, but not every rule is met</span>}</span>{area.need > 0 && <><span className="area-bar"><i style={{ width: `${(area.done / area.need) * 100}%` }} /></span><span className="small num">{area.done}/{area.need}</span></>}<span className={`status ${area.status === 'missing' ? 'none' : STATUS[area.status].tone}`}>{areaStatus(area)}</span></summary>
      {area.courses.map((c) => <Course key={c.code} program={program} area={area} c={c} />)}
      {chosen.length > 0 && <div className="area-row"><span className="dot done" /><span className="grow">{chosen.map((p) => p.name).join(' and ')}</span><button type="button" className="link" onClick={() => setTile(true)}>See its courses</button></div>}
      {tile && <AreaTile area={area} onClose={() => setTile(false)} />}
      {left > 0 && <div className="area-row"><span className="dot none" /><span className="grow">{left} credits still to choose</span><Link className="link" to="/app/courses">Find a course</Link></div>}
      {area.reasons.map((r) => (
        <div className="area-row" key={r.text}><span className={`dot ${STATUS[r.status].tone}`} /><span className="grow">{r.text}</span>{r.status === 'needs_advisor' && <button type="button" className="link" onClick={() => askAdvisor(`Hi, I have a question about ${area.name.toLowerCase()}. My planning tool can’t check this rule: ${r.text.replace(/\bAsk (an advisor )?what can take its place( here)?/, 'What can take its place$2?')}`)}>Ask an advisor</button>}</div>
      ))}
    </details>
  )
}

function Course({ program, area, c }: { program: string; area: AuditArea; c: AuditCourse }) {
  const { state, dispatch, derived } = useStore()
  const { open } = useCourse()
  const askAdvisor = useAskAdvisor()
  const status = STATUS[c.status]
  const blocks = c.status === 'low_grade' ? blockedBy(c.code, CATALOG, derived.rules) : []
  const source = derived.sources.find((p) => p.id === program)!
  const taken = state.attempts.find((a) => a.code === c.code)
  // Only areas that use a course up can compete for it.
  const choices = !taken || leavesOf(source.areas).find((l) => l.id === area.id)?.shared ? []
    : leavesOf(source.areas).filter((l) => !l.shared && l.filter && matches(taken, l.filter))
  const key = `${program}:${c.code}`
  const listed = findCourse(c.code)

  return (
    <div className="area-row">
      <span className={`dot ${status.tone}`} />
      <div className="grow">
        <button type="button" className="title-btn" onClick={() => open(c.code)}>{c.code}<span className="muted"> {c.title ?? findCourse(c.code)?.title}</span></button>
        {c.status === 'low_grade' && (
          <div className="flag low">
            {c.note ?? `Needs ${area.minGrade ?? 'D'}, you got ${c.grade}`}.{blocks.length > 0 && ` Blocks ${blocks.join(', ')}.`}{' '}
            <button type="button" className="link" onClick={() => askAdvisor(`Hi, about ${area.name}: ${c.note ?? `I got ${c.grade} in ${c.code} and it needs ${area.minGrade}`}. What are my options?`)}>Ask an advisor</button>
          </div>
        )}
        {c.status === 'needs_advisor' && c.note && <div className="small">{c.note}</div>}
      </div>
      {choices.length > 1 && (
        <label className="moves"><span className="sr-only">{c.code} counts toward</span>
          <select value={area.id} data-moved={key in state.overrides} onChange={(e) => dispatch({ type: 'override', program, code: c.code, area: e.target.value })}>
            {choices.map((l) => <option key={l.id} value={l.id}>{parentName(source.areas, l.id)}{l.name}</option>)}
          </select>
        </label>
      )}
      {listed && (c.status === 'missing' || c.status === 'planned') && <AddMenu course={listed} />}
      <span className={`status ${status.tone}`}>{status.label}</span>
    </div>
  )
}

const parentName = (areas: { name: string; children?: { id: string }[] }[], id: string) => {
  const parent = areas.find((a) => a.children?.some((c) => c.id === id))
  return parent ? `${parent.name}: ` : ''
}

function useAskAdvisor() {
  const navigate = useNavigate()
  return (draft: string) => navigate('/app/messages', { state: { draft } })
}

type Gpa = { name: string; filter?: Filter; empty: string }
const GPAS: Gpa[] = [
  { name: 'Cumulative', empty: 'No grades yet' },
  { name: 'Upper division', filter: { level_min: 300 }, empty: 'No upper division grades yet' },
]
const gpasFor = (programs: string[]): Gpa[] => [
  ...GPAS,
  ...(programs.some((p) => p.startsWith('bus-')) ? [{ name: 'Business', filter: { subjects: ['BUS', 'BUEC'] }, empty: 'No business grades yet' }] : []),
  ...(programs.some((p) => p.startsWith('cmpt-')) ? [{ name: 'Computing Science', filter: { subjects: ['CMPT', 'MACM'] }, empty: 'No computing grades yet' }] : []),
  ...(programs.includes('math-minor') ? [{ name: 'Mathematics', filter: { subjects: ['MATH', 'MACM'] }, empty: 'No math grades yet' }] : []),
  ...[['psyc', 'Psychology'], ['crim', 'Criminology'], ['econ', 'Economics'], ['cmns', 'Communication'], ['bphy', 'Kinesiology', 'BPK'], ['kin', 'Kinesiology', 'BPK'], ['bisc', 'Biology'], ['hsci', 'Health Sciences'],
    ['stat', 'Statistics'], ['pol', 'Political Science'], ['phil', 'Philosophy'], ['engl', 'English'], ['hist', 'History'], ['soc', 'Sociology', 'SA']]
    .filter(([code]) => programs.some((p) => p.startsWith(`${code}-`)))
    .map(([code, name, subject]) => ({ name: name!, filter: { subjects: [subject ?? code!.toUpperCase()] }, empty: `No ${name === 'English' ? name : name!.toLowerCase()} grades yet` })),
]

function Grades() {
  const { state, derived } = useStore()
  const [typed, setTyped] = useState(String(GRAD_GPA))
  const target = Number(typed)
  const now = state.attempts.filter((a) => a.state !== 'completed')
  const remaining = Math.max(0, DEGREE_CREDITS - derived.credits)
  const forTarget = gradeNeeded(state.attempts, remaining, target)
  const minimum = (a: Attempt): Grade => {
    const mins = derived.sources.flatMap((p) => leavesOf(p.areas)).map((l) => minGradeIn(l.rule, a))
    return mins.reduce<Grade>((hi, g) => (POINTS[g] > POINTS[hi] ? g : hi), 'D')
  }

  return (
    <div className="grades">
      <div className="stats">
        {gpasFor(state.programs).map((g) => {
          const value = gpa(state.attempts, g.filter)
          return <div key={g.name}><span>{g.name} GPA</span><b>{value === null ? '–' : value.toFixed(2)}</b><small>{value === null ? g.empty : 'From completed courses'}</small></div>
        })}
      </div>
      <div className="split">
        <section className="grow">
          <h2>What grade do I need?</h2>
          <p className="muted">The lowest grade that still counts for your program.</p>
          <div className="lines">
            {now.map((a) => (
              <div className="line" key={a.code}><span className="line-code">{a.code}</span><span className="grow">{a.title}{levelOf(a.code) >= 300 && <small>Upper division</small>}</span><span className="small">{a.state === 'enrolled' ? 'In progress' : 'Planned'}</span><b className="needed">{minimum(a)}</b></div>
            ))}
            {!now.length && <p className="empty">Nothing in progress or planned. Add courses to your plan first.</p>}
          </div>
        </section>
        <section className="card split-side">
          <h2>Reach a GPA</h2>
          <label className="field-label">Target cumulative GPA
            <input type="number" min={0} max={4.33} step={0.1} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
          <p className="answer" aria-live="polite">
            {!remaining ? 'You have all your credits, so there’s nothing left to raise it with.'
              : !Number.isFinite(target) || target <= 0 ? 'Enter a target above 0.'
                : forTarget === null ? `${target.toFixed(2)} is out of reach with ${remaining} credits left.`
                  : <><b>{forTarget}</b> or better in each of your last {remaining} credits.</>}
          </p>
          <p className="small">An estimate from the grades here. SFU decides which attempts count, so check with an advisor.</p>
        </section>
      </div>
    </div>
  )
}
