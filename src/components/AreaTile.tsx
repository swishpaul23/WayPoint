import { Link } from 'react-router-dom'
import { CATALOG, findCourse } from '../data/catalog'
import { leavesOf, type AuditArea } from '../engine/audit'
import { evaluate, listedIn, minGradeIn, notesIn } from '../engine/rules'
import type { Rule, Status } from '../engine/types'
import { useStore } from '../state/store'
import { Dialog } from './Dialog'
import { Icon } from './Icon'
import { AREA_STATUS, areaStatus, STATUS } from './status'
import { useCourse } from './useCourse'

/** Whether an area has more to say than the graph can show: a program to declare, or a rule that isn't about courses. */
export const hasTile = (a: AuditArea) => !!a.declares || (!a.courses.length && !a.children.length && a.need === 0 && a.reasons.length > 0)

export function AreaTile({ area, onClose }: { area: AuditArea; onClose: () => void }) {
  const { derived } = useStore()
  const chosen = derived.sources.filter((p) => area.declares?.includes(p.id))
  const title = chosen.length ? chosen.map((p) => p.name).join(' and ') : area.name
  return (
    <Dialog label={title} className="area-tile" onClose={onClose}>
      <div className="row between"><span className="muted">{chosen.length ? area.name : 'Requirement'}</span><button type="button" className="x" aria-label="Close" onClick={onClose}><Icon name="close" size={16} /></button></div>
      <h2 className="dialog-title">{title}</h2>
      <p className="tile-status"><span className={`status ${area.status === 'missing' ? 'none' : STATUS[area.status].tone}`}>{areaStatus(area)}</span></p>
      {area.reasons.map((r) => <p key={r.text} className="muted">{area.declares && area.status === 'missing' ? 'You haven’t told us which one you declared.' : `${r.text}.`}</p>)}
      {area.declares && !chosen.length && <div className="dialog-actions"><Link className="btn block" to="/app/profile">Choose it in Profile</Link></div>}
      {chosen.some((p) => p.maybe) && <p className="small">SFU has changed this list. <Link className="text-link" to="/app/profile">Set when you declared</Link> to see yours for sure.</p>}
      {chosen.map((p) => <Offered key={p.id} id={p.id} />)}
    </Dialog>
  )
}

/** Every course a concentration offers, by requirement, with the finished ones first. */
function Offered({ id }: { id: string }) {
  const { derived } = useStore()
  const { open } = useCourse()
  const source = derived.sources.find((p) => p.id === id)!
  const checked = new Map(derived.programs.find((p) => p.id === id)!.areas.flatMap(function flat(a): [string, AuditArea][] { return a.children.length ? a.children.flatMap(flat) : [[a.id, a]] }))
  const statusOf = (code: string, rule?: Rule): Status =>
    evaluate({ type: 'course', course: code, min_grade: minGradeIn(rule, findCourse(code) ?? { code, credits: 3 }) }, derived.rules).status
  const order: Status[] = ['met', 'in_progress', 'planned', 'low_grade', 'needs_advisor', 'missing']
  return leavesOf(source.areas).map((a) => {
    const codes = listedIn(a.rule, CATALOG)
    if (!codes.length) return null
    const rows = codes.map((code) => ({ code, status: statusOf(code, a.rule) })).sort((x, y) => order.indexOf(x.status) - order.indexOf(y.status) || x.code.localeCompare(y.code))
    return (
      <section key={a.id}>
        <div className="row between"><h3 className="label">{a.name}</h3><span className="small">{AREA_STATUS[checked.get(a.id)?.status ?? 'missing']}</span></div>
        <ul className="offered">
          {rows.map(({ code, status }) => (
            <li key={code}><button type="button" data-done={status === 'met'} onClick={() => open(code)}>
              {status === 'met' ? <span className="offered-check"><Icon name="check" size={12} /></span> : <span className={`dot ${STATUS[status].tone}`} />}
              <span className="offered-code">{code}</span><span className="grow">{findCourse(code)?.title ?? <span className="muted">No details yet</span>}</span>
              {status !== 'missing' && <span className={`status ${STATUS[status].tone}`}>{STATUS[status].label}</span>}
            </button></li>
          ))}
        </ul>
        {notesIn(a.rule).map((n) => <p key={n} className="small">{n}.</p>)}
      </section>
    )
  })
}
