import { Icon } from '../components/Icon'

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

/** Chat isn't built yet. Until then the question box is taped off and this page points to real advisors. */
export function AskAdvisor() {
  return (
    <>
      <h1>Ask an advisor</h1>
      <p className="sub">Advisor chat is coming soon. For now, use the links on this page to reach a real SFU advisor.</p>
      <div className="split ask">
        <div className="grow">
          <section className="card taped" tabIndex={0} aria-label="Your question, coming soon">
            <div className="taped-off" inert>
              <h2><label htmlFor="question">Your question</label></h2>
              <textarea id="question" rows={7} disabled placeholder="Can I take BUS 254 and BUS 360W in the same term?" />
              <div className="row end"><button type="button" className="btn" disabled>Send question</button></div>
            </div>
            <span className="tape" aria-hidden="true" />
            <span className="soon-tip" aria-hidden="true">Coming soon</span>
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
