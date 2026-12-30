import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AddMenu } from '../components/AddMenu'
import { Glide } from '../components/Glide'
import { Icon } from '../components/Icon'
import { RequirementGraph } from '../components/RequirementGraph'
import { STATUS } from '../components/status'
import { useCourse } from '../components/useCourse'
import { CATALOG, creditsOf, findCourse } from '../data/catalog'
import { ADVISOR, DEGREE_CREDITS, GRAD_GPA, PROGRAMS } from '../data/sample'
import { leavesOf, stillToChoose, unfinished, type AuditArea, type AuditCourse } from '../engine/audit'
import { gpa, gradeNeeded, levelOf, POINTS } from '../engine/grades'
import { blockedBy } from '../engine/rules'
import { termName } from '../engine/terms'
import type { Filter, Grade } from '../engine/types'
import { useStore } from '../state/store'

const VIEWS = [['graph', 'Graph'], ['list', 'Checklist'], ['grades', 'Grades']] as const

export function Requirements() {
  const { state, derived } = useStore()
  const [params, setParams] = useSearchParams()
  // The graph needs width, so phones start on the checklist.
  const asked = VIEWS.find(([id]) => id === params.get('view'))?.[0]
  const view = asked ?? (window.innerWidth < 760 ? 'list' : 'graph')
  const minor = derived.programs.length > 1
  const calendar = derived.programs[0]!.calendarTerm

  return (
    <>
      <div className="row between wrap gap-16 top">
        <div>
          <div className="eyebrow">Degree planning</div>
          <h1>Requirement areas</h1>
          <p className="sub">
            Your whole major{minor && ' and minor'}, using the {termName(calendar)} calendar.{' '}
            {state.profile.admitted === calendar ? 'That’s the term you were admitted.'
              : `You were admitted in ${termName(state.profile.admitted)}, and that calendar isn’t loaded yet, so check these with an advisor.`}
          </p>
        </div>
        <div className="row gap-12">
          <Glide className="quiet" label="View" options={VIEWS} value={view} onChange={(id) => setParams({ view: id }, { replace: true })} />
          <Link className="btn soft" to="/app/plan"><Icon name="back" size={14} />Degree plan</Link>
        </div>
      </div>
      <div key={view} className="view" data-guide="requirements">
        {view === 'list' ? <Checklist /> : view === 'grades' ? <Grades /> : <RequirementGraph programs={derived.programs} />}
      </div>
    </>
  )
}

function Checklist() {
  const { derived } = useStore()
  return (
    <div className="checklist">
      {derived.programs.map((p) => (
        <section key={p.id}>
          <div className="row between program-head"><h2>{p.name}</h2><span className="muted">{p.done} of {p.need} credits done</span></div>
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
  const left = stillToChoose(area, creditsOf)
  return (
    <details className="area" open={area.status !== 'met'}>
      <summary><span className="chev"><Icon name="chevron" /></span><span className="grow">{area.name}{unfinished(area) && <span className="muted small"> Credits done, but not every rule is met</span>}</span><span className="area-bar"><i style={{ width: `${area.need ? (area.done / area.need) * 100 : 0}%` }} /></span><span className="small num">{area.done}/{area.need}</span></summary>
      {area.courses.map((c) => <Course key={c.code} program={program} area={area} c={c} />)}
      {left > 0 && <div className="area-row"><span className="dot none" /><span className="grow">{left} credits still to choose</span><Link className="link" to="/app/courses">Find a course</Link></div>}
      {area.reasons.map((r) => (
        <div className="area-row" key={r.text}><span className={`dot ${STATUS[r.status].tone}`} /><span className="grow">{r.text}</span>{r.status === 'needs_advisor' && <button type="button" className="link" onClick={() => askAdvisor(`Hi ${ADVISOR.short}, I have a question about ${area.name.toLowerCase()}. The app can’t check this rule: ${r.text}.`)}>Ask an advisor</button>}</div>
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
  const source = PROGRAMS.find((p) => p.id === program)!
  const required = leavesOf(source.areas).some((l) => l.required?.includes(c.code))
  const choices = leavesOf(source.areas)
  const key = `${program}:${c.code}`
  const listed = findCourse(c.code)

  return (
    <div className="area-row">
      <span className={`dot ${status.tone}`} />
      <div className="grow">
        <button type="button" className="title-btn" onClick={() => open(c.code)}>{c.code}<span className="muted"> {c.title ?? findCourse(c.code)?.title}</span></button>
        {c.status === 'low_grade' && (
          <div className="flag low">
            Needs {area.minGrade ?? 'D'}, you got {c.grade}.{blocks.length > 0 && ` Blocks ${blocks.join(', ')}.`}{' '}
            <button type="button" className="link" onClick={() => askAdvisor(`Hi ${ADVISOR.short}, I got ${c.grade} in ${c.code} and ${area.name} needs ${area.minGrade}. What are my options?`)}>Ask an advisor</button>
          </div>
        )}
      </div>
      {c.status !== 'missing' && !required && choices.length > 1 && (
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

const GPAS: { name: string; filter?: Filter; empty: string }[] = [
  { name: 'Cumulative', empty: 'No grades yet' },
  { name: 'Upper division', filter: { level_min: 300 }, empty: 'No upper division grades yet' },
  { name: 'Computer Science', filter: { subjects: ['CS', 'CMPT', 'MACM'] }, empty: 'No grades yet' },
  { name: 'Business', filter: { subjects: ['BUS'] }, empty: 'No business grades yet' },
]

function Grades() {
  const { state, derived } = useStore()
  const [typed, setTyped] = useState(String(GRAD_GPA))
  const target = Number(typed)
  const now = derived.attempts.filter((a) => a.state !== 'completed')
  const remaining = Math.max(0, DEGREE_CREDITS - derived.credits)
  const forTarget = gradeNeeded(state.attempts, remaining, target)
  const minimum = (code: string): Grade => {
    const mins = derived.programs.flatMap((p) => p.areas.flatMap((a) => (a.children.length ? a.children : [a])))
      .filter((a) => a.courses.some((c) => c.code === code)).map((a) => a.minGrade ?? 'D')
    return mins.reduce<Grade>((hi, g) => (POINTS[g] > POINTS[hi] ? g : hi), 'D')
  }

  return (
    <div className="grades">
      <div className="stats">
        {GPAS.map((g) => {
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
              <div className="line" key={a.code}><span className="line-code">{a.code}</span><span className="grow">{a.title}{levelOf(a.code) >= 300 && <small>Upper division</small>}</span><span className="small">{a.state === 'enrolled' ? 'In progress' : 'Planned'}</span><b className="needed">{minimum(a.code)}</b></div>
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
