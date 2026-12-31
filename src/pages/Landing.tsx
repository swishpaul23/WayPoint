import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { BRAND, UNOFFICIAL } from '../brand'
import { Feedback } from '../components/Feedback'
import { Glide } from '../components/Glide'
import { Icon } from '../components/Icon'

const PROBLEMS = [
  ['Requirements are scattered.', 'Calendar pages, course outlines and your own spreadsheet rarely agree at a glance.'],
  ['One missed prerequisite can cost a term.', 'You often find out when registration opens and the course is out of reach.'],
  ['Simple questions wait in line.', 'A quick check can mean waiting for an appointment or a reply.'],
] as const
const TABS = [
  ['Academic calendar', 'Which year’s requirements apply to me?'],
  ['Course outlines', 'Prerequisite: CMPT 225 and MACM 101…'],
  ['my-plan-FINAL-v3.xlsx', 'Does co-op move everything?'],
  ['Inbox', 'Re: Re: advising appointment'],
] as const
const FEATURES = [
  { tab: 'Degree plan', title: 'See every term, from past to graduation', text: 'Open any semester, mark one as co-op, and the plan applies that term’s credit limit.' },
  { tab: 'Course explorer', title: 'Check requisites before you commit', text: 'Search courses, see what each one needs and what it unlocks, then send it straight to your draft.' },
  { tab: 'Advisor messages', title: 'Coming soon: ask without waiting in line', text: 'You’ll be able to message an advisor, check walk-in hours and get quick answers to common questions.' },
] as const

export function Landing() {
  const problem = useRef<HTMLElement>(null)
  const [seen, setSeen] = useState(false)
  const [tab, setTab] = useState(0)
  const [writing, setWriting] = useState(false)

  useEffect(() => {
    document.title = `${BRAND} · Know exactly what to take next`
    const watch = new IntersectionObserver(([e]) => { if (e?.isIntersecting) setSeen(true) }, { threshold: 0.2 })
    if (problem.current) watch.observe(problem.current)
    return () => watch.disconnect()
  }, [])

  return (
    <>
    <div className="landing">
      <header>
        <div className="logo"><span className="mark"><Icon name="compass" size={21} /></span>{BRAND}<span className="unofficial-tag">Unofficial</span></div>
        <nav aria-label="Page"><a href="#why">Why us</a><a href="#features">Features</a><a href="#mission">Mission</a><Link className="login" to="/app">Sign in</Link></nav>
      </header>

      <main>
        <section className="land-hero">
          <div className="copy">
            <h1>Know exactly what to take next.</h1>
            <p>Your degree plan and courses in one place, built around how SFU students actually plan. Advisor chat is coming soon.</p>
            <div className="row gap-12 wrap"><Link className="btn big" to="/start">Sign up</Link><Link className="btn big soft" to="/app">Sign in</Link></div>
            <small>Use any Google account.<br /><b>{UNOFFICIAL}</b></small>
          </div>
          <div className="map">
            <svg viewBox="0 0 560 440" aria-hidden="true">
              <path className="draw" pathLength={1} d="M50 370H170Q190 370 190 350V290Q190 270 210 270H300" />
              <path className="dots" d="M300 270H370Q390 270 390 250V130Q390 110 410 110H490" />
              <circle cx="50" cy="370" r="9" /><circle cx="190" cy="320" r="9" /><circle cx="490" cy="110" r="9" />
              <circle cx="300" cy="270" r="26" className="pulse" /><circle cx="300" cy="270" r="11" className="solid" />
              <path className="flag" d="M490 98V50H528L516 64L528 78H490" />
              <text x="36" y="405">First year</text><text x="300" y="320" textAnchor="middle">You are here</text><text x="490" y="148" textAnchor="middle">Graduation</text>
            </svg>
            <div className="float-chip one">CMPT 354<small>Ready to take this spring</small></div>
            <div className="float-chip two">72 of 120<small>credits completed</small></div>
          </div>
        </section>

        <section id="why" className="problem" ref={problem} data-seen={seen}>
          <div><h2>Planning a degree shouldn’t take six open tabs.</h2><ul>{PROBLEMS.map(([t, d]) => <li key={t}>{t}<span>{d}</span></li>)}</ul></div>
          <div className="pile" aria-hidden="true">{TABS.map(([t, d]) => <div key={t}><i />{t}<span>{d}</span></div>)}</div>
        </section>

        <section id="features" className="features">
          <h2>Everything you plan with, connected.</h2>
          <Glide label="Features" options={FEATURES.map((f, i) => [i, f.tab] as const)} value={tab} onChange={setTab} />
          <div className="panels">
            {FEATURES.map((f, i) => <div className="feature" key={f.tab} data-on={tab === i} inert={tab !== i}><div><h3>{f.title}</h3><p>{f.text}</p></div><Demo index={i} /></div>)}
          </div>
          <div className="trust">
            <div><b>Your transcript and grades stay out of Gemini and our logs.</b><span>We read the transcript PDF once and don’t keep it.</span></div>
            <div><b>This is not an official SFU service.</b><span>Check anything that affects enrolment or graduation with SFU or an academic advisor.</span></div>
          </div>
        </section>

        <section id="mission" className="mission">
          <h2>No student should discover a missing course in their final year.</h2>
          <p>Our mission is to make the path to graduation clear from the first term, so students spend their time learning instead of decoding requirements.</p>
          <Link className="btn big white" to="/start">Start your plan</Link>
        </section>
      </main>

      <footer>
        <div className="foot-cols">
          <div><div className="logo"><span className="mark"><Icon name="compass" size={21} /></span>{BRAND}</div><p><b>About us</b><br />A degree planning tool made by SFU students, for SFU students.</p></div>
          <div><h3>Explore</h3><a href="#why">Why us</a><a href="#features">Features</a><a href="#mission">Mission</a></div>
          <div><h3>Contact</h3><button type="button" onClick={() => setWriting(true)}>Send feedback</button><span>Burnaby, BC</span></div>
          {/* Plain text until these pages and accounts exist. */}
          <div><h3>Socials</h3><span>Instagram</span><span>LinkedIn</span><span>GitHub</span></div>
          <div><h3>Legal</h3><span>Terms of use</span><span>Privacy policy</span><span>Accessibility</span></div>
        </div>
        <div className="base">© 2026 {BRAND}. A student-built tool, not an official SFU service.</div>
      </footer>
    </div>
    {/* Outside .landing, so its large headings don't apply here. */}
    {writing && <Feedback onClose={() => setWriting(false)} />}
    </>
  )
}

function Demo({ index }: { index: number }) {
  if (index === 0) return (
    <div className="demo" aria-hidden="true">
      <div className="demo-term"><b>Fall 2026</b><span>CMPT 225</span><span>MACM 101</span></div>
      <div className="demo-term now"><b>Spring 2027</b><span>CMPT 354</span><span>MACM 201</span></div>
      <div className="demo-term"><b>Summer 2027, co-op</b><span>Co-op course, 1 credit</span><span className="open">Add 1 more course</span></div>
    </div>
  )
  if (index === 1) return (
    <div className="demo stack" aria-hidden="true"><div className="row gap-16"><span className="demo-node ok">CMPT 225 · done</span><span className="demo-node ok">MACM 101 · done</span></div><i /><span className="demo-node main">CMPT 354</span><i /><span className="demo-node">Unlocks upper-division courses</span></div>
  )
  return (
    <div className="demo stack talk" aria-hidden="true"><span className="bubble me">Can I take CMPT 354 alongside co-op?</span><span className="bubble them">Yes, as your one extra course. Check your total stays at 4 credits.</span><div className="row gap-8 wrap"><em>Walk-in hours</em><em>Add or drop dates</em><em>Co-op rules</em></div></div>
  )
}
