import { useState } from 'react'
import { Link } from 'react-router-dom'
import { hasAccounts } from '../account/client'
import { Dialog } from '../components/Dialog'
import { Icon } from '../components/Icon'
import { NOT_LISTED, programTitle } from '../data/catalog'
import { ADD_DEADLINES, CURRENT_TERM, DEGREE_CREDITS, SCHEDULE } from '../data/sample'
import { termName } from '../engine/terms'
import { useStore } from '../state/store'

// Rooms and times are made up, so real accounts don't show them.
const MEETINGS = hasAccounts ? [] : SCHEDULE
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']

function clock(minutes: number, withPeriod = true) {
  const h = Math.floor(minutes / 60)
  const text = `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')}`
  return withPeriod ? `${text} ${h < 12 ? 'AM' : 'PM'}` : text
}

export function Overview() {
  const { state, derived } = useStore()
  const [details, setDetails] = useState(false)
  const [week, setWeek] = useState(false)
  const current = state.attempts.filter((a) => a.state === 'enrolled')
  const credits = current.reduce((n, a) => n + a.credits, 0)
  const percent = Math.min(100, Math.round((derived.credits / DEGREE_CREDITS) * 100))
  const addBy = ADD_DEADLINES[derived.nextTerm]
  const target = state.profile.graduation

  return (
    <>
      <h1>Welcome back{state.profile.preferred && `, ${state.profile.preferred}`}.</h1>
      <p className="sub">See where you stand and make a plan for what’s next.</p>

      {!state.programs.length && <div className="note"><b>Choose your program.</b> We now check your courses against SFU’s real requirements. <Link className="link" to="/app/profile">Choose it in Profile</Link></div>}

      <section className="hero-card" aria-label="Degree progress">
        <div>
          <div className="hero-label">{programTitle(state.programs) || (state.programs.length ? NOT_LISTED : 'No program chosen')}</div>
          <div className="hero-count"><b>{derived.credits}</b> / {DEGREE_CREDITS} credits completed</div>
          <div className="hero-bar"><i style={{ width: `${percent}%` }} /></div>
          <div className="hero-note">{percent}% complete{target && ` · Target graduation: ${termName(target)}`}</div>
          <Link className="btn white" to="/app/plan">Open degree plan<Icon name="arrow" size={14} /></Link>
        </div>
        <Path percent={percent} />
      </section>

      <div className="shortcuts">
        <Link to="/app/plan"><span className="tile"><Icon name="plan" /></span><span className="grow">Plan my degree<small>Build your {termName(derived.nextTerm).split(' ')[0]?.toLowerCase()} schedule.</small></span><Icon name="arrow" /></Link>
        <Link to="/app/courses"><span className="tile"><Icon name="book" /></span><span className="grow">Explore courses<small>Check prerequisites and ask questions.</small></span><Icon name="arrow" /></Link>
        <Link to="/app/requirements"><span className="tile"><Icon name="graph" /></span><span className="grow">Check requirements<small>See what’s done and what’s left.</small></span><Icon name="arrow" /></Link>
      </div>

      <div className="split">
        <section className="grow">
          <div className="row between wrap gap-12">
            <div><h2>Your current semester</h2><div className="muted">{termName(CURRENT_TERM)} · {current.length} {current.length === 1 ? 'course' : 'courses'}</div></div>
            <span className="tag-box">{credits} credits · In progress</span>
          </div>
          <div className="lines">
            {current.map((a) => {
              const m = MEETINGS.find((s) => s.code === a.code)
              return (
                <div className="line" key={a.code}>
                  <span className="line-code">{a.code}</span>
                  <span className="grow">{a.title}{details && m && <small>{m.days.map((d) => DAYS[d]).join(' & ')} · {clock(m.start, false)} – {clock(m.end)} · {m.room}</small>}</span>
                  {m && <span className="small">Section {m.section}</span>}
                </div>
              )
            })}
            {!current.length && <p className="empty">No courses in progress this term.</p>}
          </div>
          {current.length > 0 && MEETINGS.length > 0 && (
            <div className="row between">
              <button type="button" className="btn soft" onClick={() => setWeek(true)}>View weekly schedule<Icon name="arrow" size={14} /></button>
              <button type="button" className="link" aria-expanded={details} onClick={() => setDetails(!details)}>{details ? 'Hide details' : 'Show details'}<span className={details ? 'flip' : ''}><Icon name="chevron" size={14} /></span></button>
            </div>
          )}
        </section>
        <div className="split-side">
          <section className="card">
            <div className="row gap-12"><span className="tile"><Icon name="chat" /></span><div>Need an advisor?<small>Chat is coming soon</small></div></div>
            <p className="muted">For now, find your faculty’s SFU advisors here.</p>
            <Link className="btn soft" to="/app/messages">Find an advisor<Icon name="arrow" size={14} /></Link>
          </section>
          {addBy && <div className="row gap-12 notice"><span className="tile"><Icon name="calendar" /></span><div>Last day to add {termName(derived.nextTerm).split(' ')[0]?.toLowerCase()} classes<small>{addBy}. <a className="text-link" href="https://www.sfu.ca/students/deadlines/spring.html" target="_blank" rel="noreferrer">Check SFU’s dates</a></small></div></div>}
        </div>
      </div>
      {week && <Week credits={credits} onClose={() => setWeek(false)} />}
    </>
  )
}

/** The route from first year to graduation, with the marker placed by real progress. */
function Path({ percent }: { percent: number }) {
  const d = 'M20 165H120Q135 165 135 150V120Q135 105 150 105H345Q360 105 360 90V55Q360 40 375 40H520'
  const at = POINTS.find((p) => p.at >= percent) ?? POINTS.at(-1)!
  const prev = POINTS[Math.max(0, POINTS.indexOf(at) - 1)]!
  const f = at.at === prev.at ? 0 : (percent - prev.at) / (at.at - prev.at)
  const x = prev.x + (at.x - prev.x) * f
  const y = prev.y + (at.y - prev.y) * f
  return (
    <svg className="hero-path" viewBox="0 0 560 200" aria-hidden="true">
      <path d={d} className="ahead" />
      <path d={d} className="behind" pathLength={100} strokeDasharray={`${percent} 100`} />
      <circle cx="20" cy="165" r="7" className="stop" /><circle cx="520" cy="40" r="7" className="stop" />
      <path d="M521 20V4h20l-5 5 5 5h-20" className="flag" />
      <circle cx={x} cy={y} r="24" className="halo" /><circle cx={x} cy={y} r="10" className="here" />
      <text x="8" y="192">First year</text>
      {percent > 12 && percent < 88 && <text x={x} y={y + 44} textAnchor="middle">You are here</text>}
      <text x="552" y="70" textAnchor="end">Graduation</text>
    </svg>
  )
}
// Corners of the path above, by share of its length (625 units).
const POINTS = [[0, 20, 165], [18.4, 135, 165], [28, 135, 105], [64, 360, 105], [74.4, 360, 40], [100, 520, 40]].map(([at, x, y]) => ({ at: at!, x: x!, y: y! }))

const START = 9 * 60
const HOURS = [9, 10, 11, 12, 13, 14, 15, 16]
const SCALE = 52 / 60

function Week({ credits, onClose }: { credits: number; onClose: () => void }) {
  return (
    <Dialog label="Your week" className="week" onClose={onClose}>
      <div className="row between">
        <div><h2>Your week</h2><div className="muted">{termName(CURRENT_TERM)} · {credits} credits</div></div>
        <button type="button" className="btn soft" onClick={onClose}>Close</button>
      </div>
      <div className="week-scroll">
        <div className="week-days">{DAYS.map((d) => <div key={d}>{d}</div>)}</div>
        <div className="week-grid">
          {HOURS.map((h) => <div key={h} className="week-hour" style={{ top: (h * 60 - START) * SCALE }}>{h % 12 || 12} {h < 12 ? 'AM' : 'PM'}</div>)}
          <div className="week-cols">
            {DAYS.map((d, day) => (
              <div key={d}>
                {MEETINGS.filter((m) => m.days.includes(day)).map((m) => (
                  <div key={m.code} className="week-block" style={{ top: (m.start - START) * SCALE, height: (m.end - m.start) * SCALE - 4 }}>
                    <b>{m.code}</b>{clock(m.start, false)} – {clock(m.end, false)}<i>{m.room}</i>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  )
}
