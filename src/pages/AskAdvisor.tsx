import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useToast } from '../components/Toast'

const QUESTIONS = [
  ['How do I add a course to my plan?', 'Open Course explorer, pick a course, choose a term and add it to your draft.'],
  ['Does a draft register me?', 'No. A draft is only a plan. You still register through goSFU.'],
  ['Where do I see my requirements?', 'Open Degree plan and select Requirement areas.'],
] as const

/** SFU's own advising pages. Checked December 31, 2026. */
const OFFICES = [
  ['Business', 'https://www.sfu.ca/beedie/current-students/undergraduate/academic-advising.html'],
  ['Arts and Social Sciences', 'https://www.sfu.ca/fass/undergrad/advising-and-resources.html'],
  ['Applied Sciences', 'https://www.sfu.ca/fas/study/support-services/academic-advising.html'],
  ['Science', 'https://www.sfu.ca/science/undergraduate-students/current-students/student-support/student-advising.html'],
  ['Health Sciences', 'https://www.sfu.ca/fhs/undergraduate/current/advising.html'],
  ['Communication, Art and Technology', 'https://www.sfu.ca/fcat/current-students/advising.html'],
  ['Student Services, for academic difficulty', 'https://www.sfu.ca/students/academicadvising/advising-hours.html'],
] as const

/** Chat isn't built yet. Until then this helps a student word a question and find a real advisor. */
export function AskAdvisor() {
  const location = useLocation()
  const toast = useToast()
  const prefill = (location.state as { draft?: string } | null)?.draft
  const [text, setText] = useState(prefill ?? '')
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (prefill) { setText(prefill); box.current?.focus() } }, [prefill, location.key])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text.trim())
      toast('Copied. Paste it into an email to your advisor.')
    } catch {
      box.current?.select()
      toast('We couldn’t copy it. It’s selected, so copy it yourself.')
    }
  }

  return (
    <>
      <h1>Ask an advisor</h1>
      <p className="sub">Advisor chat is coming soon. For now, write your question here and take it to a real SFU advisor.</p>
      <div className="split ask">
        <div className="grow">
          <section className="card" data-guide="composer">
            <h2><label htmlFor="question">Your question</label></h2>
            <textarea id="question" ref={box} rows={7} value={text} placeholder="Can I take BUS 254 and BUS 360W in the same term?" onChange={(e) => setText(e.target.value)} />
            <div className="row between wrap gap-12"><small>Not sent or saved anywhere.</small><button type="button" className="btn" disabled={!text.trim()} onClick={() => void copy()}>Copy question</button></div>
          </section>
          <section className="side-block">
            <h2>Quick questions</h2>
            {QUESTIONS.map(([q, a]) => <details key={q} className="question"><summary>{q}<span className="chev"><Icon name="chevron" size={14} /></span></summary><p>{a}</p></details>)}
          </section>
        </div>
        <section className="split-side">
          <h2>Find your advisor</h2>
          <p className="muted">Each faculty has its own contacts and hours. These open SFU’s site.</p>
          <ul className="offices">{OFFICES.map(([name, url]) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{name}<Icon name="arrow" size={16} /><span className="sr-only"> (opens in a new tab)</span></a></li>)}</ul>
        </section>
      </div>
    </>
  )
}
