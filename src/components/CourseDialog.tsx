import { useNavigate } from 'react-router-dom'
import { CATALOG, findCourse, SAME_AS } from '../data/catalog'
import { attemptsOf, blockedBy, coursesIn, evaluate, unlocks } from '../engine/rules'
import type { Course, Status } from '../engine/types'
import { useStore } from '../state/store'
import { AddMenu } from './AddMenu'
import { Dialog } from './Dialog'
import { Icon } from './Icon'
import { STATUS } from './status'
import { useCourse } from './useCourse'

export function CourseDialog() {
  const { code, requisites, close, showRequisites } = useCourse()
  const { state } = useStore()
  if (!code) return null
  const taken = state.attempts.find((a) => a.code === code)
  const course: Course | undefined = findCourse(code) ?? (taken && { code, title: taken.title, credits: taken.credits })
  if (!course) return null
  return requisites
    ? <Dialog key="req" label={`${code} requisites`} className="wide" onClose={close}><Requisites course={course} onBack={() => showRequisites(false)} /></Dialog>
    : <Dialog key="card" label={`${code} ${course.title}`} onClose={close}><Card course={course} onClose={close} onCheck={() => showRequisites(true)} /></Dialog>
}

function Card({ course, onClose, onCheck }: { course: Course; onClose: () => void; onCheck: () => void }) {
  const { derived } = useStore()
  const record = attemptsOf(course.code, derived.rules).filter((a) => a.state !== 'draft')[0]
  const blocks = record?.grade ? blockedBy(record.code, CATALOG, derived.rules) : []
  return (
    <>
      <div className="row between">
        <span className="code">{course.code} · {course.credits} credits</span>
        <button type="button" className="round" aria-label="Close" onClick={onClose}><Icon name="close" size={14} /></button>
      </div>
      <h2 className="dialog-title">{course.title}</h2>
      {course.description && <p className="muted">{course.description}</p>}
      {course.topics && (
        <><h3 className="label">Course content</h3><div className="chips">{course.topics.map((t) => <span key={t}>{t}</span>)}</div></>
      )}
      <h3 className="label">Instructor</h3>
      <div className="row gap-12"><span className="avatar">?</span><div>To be announced<div className="small">From the course outline for the term</div></div></div>
      <h3 className="label">Student reviews</h3>
      <div className="inset">Sample review<div className="muted">Placeholder showing where a student’s comment on workload and exams would go.</div></div>
      <div className="dialog-actions">
        {record ? (
          <div className="taken">
            {record.state === 'enrolled' ? `You’re taking ${record.code} now` : `You completed ${record.code} with ${record.grade}`}
            {blocks.length > 0 && <> · this grade blocks {blocks.join(', ')}</>}
          </div>
        ) : null}
        {(!record || blocks.length > 0) && findCourse(course.code) && <AddMenu course={course} solid />}
        <button type="button" className="pill-btn" onClick={onCheck}>Check requisites</button>
      </div>
    </>
  )
}

const BOX = { w: 200, h: 64, gap: 12 }

function Requisites({ course, onBack }: { course: Course; onBack: () => void }) {
  const { derived } = useStore()
  const navigate = useNavigate()
  const { open } = useCourse()
  const ctx = derived.rules
  const statusOf = (code: string): Status => evaluate({ type: 'course', course: code, min_grade: 'C-' }, ctx).status
  const before = coursesIn(course.prereq)
  const after = unlocks(course.code, CATALOG, SAME_AS).map((c) => c.code)
  const result = course.prereq && evaluate(course.prereq, ctx)
  const message = !result ? 'No prerequisites for this course.'
    : result.status === 'met' ? 'You have completed every requirement.'
      : result.reasons.map((r) => r.text).join('. ') || 'The rest is in your plan.'

  const rows = Math.max(before.length, after.length, 1)
  const height = rows * (BOX.h + BOX.gap) - BOX.gap
  const top = (i: number, n: number) => (height - (n * (BOX.h + BOX.gap) - BOX.gap)) / 2 + i * (BOX.h + BOX.gap)
  const mid = height / 2
  const curve = (x: number, y1: number, y2: number) => `M${x} ${y1} C${x + 40} ${y1} ${x + 42} ${y2} ${x + 82} ${y2}`

  const box = (code: string, x: number, y: number, main = false) => {
    const status = statusOf(code)
    return (
      <button type="button" key={code} className={`req-node ${STATUS[status].tone} ${main ? 'main' : ''}`} style={{ left: x, top: y }} disabled={main} onClick={() => open(code)}>
        {code}<small>{STATUS[status].label}</small>
      </button>
    )
  }

  return (
    <>
      <div className="row between">
        <button type="button" className="round-text" onClick={onBack}><Icon name="back" size={13} />Back</button>
        <h2 className="req-title">{course.code} requisites</h2>
        <span className="req-spacer" />
      </div>
      <p className="muted center">{message}</p>
      <div className="req-scroll">
        <div className="req-cols"><span>Requirements</span><span>This course</span><span>Unlocks</span></div>
        <div className="req-map" style={{ height }}>
          <svg width="764" height={height} aria-hidden="true">
            {before.map((c, i) => <path key={c} d={curve(200, top(i, before.length) + 32, mid)} className={`tone-${STATUS[statusOf(c)].tone}`} />)}
            {after.map((c, i) => <path key={c} d={curve(482, mid, top(i, after.length) + 32)} className="tone-none" />)}
          </svg>
          {before.length ? before.map((c, i) => box(c, 0, top(i, before.length))) : <span className="req-node none empty" style={{ left: 0, top: mid - 32 }}>None</span>}
          {box(course.code, 282, mid - 32, true)}
          {after.length ? after.map((c, i) => box(c, 564, top(i, after.length))) : <span className="req-node none empty" style={{ left: 564, top: mid - 32 }}>Nothing listed</span>}
        </div>
      </div>
      <div className="row between wrap gap-12 req-foot">
        <div className="legend"><span className="done">Completed</span><span className="now">In progress</span><span className="plan">Planned</span><span className="low">Low grade</span><span className="none">Not taken</span></div>
        <button type="button" className="link" onClick={() => navigate('/app/messages', { state: { draft: `Hi Dr. Rivera, I have a question about the requisites for ${course.code}. The app says: ${message}` } })}>Ask an advisor</button>
      </div>
    </>
  )
}
