import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { AddMenu } from '../components/AddMenu'
import { CourseHelp } from '../components/CourseHelp'
import { Icon } from '../components/Icon'
import { useCourse } from '../components/useCourse'
import { useRubberBand } from '../components/useRubberBand'
import { CATALOG } from '../data/catalog'
import { subjectName } from '../data/subjects'
import { subjectOf } from '../engine/grades'

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
/** Rows past this one arrive together, so a long list never keeps the student waiting. */
const LAST_STEP = 10

export function AllCategories() {
  const { open } = useCourse()
  const [letter, setLetter] = useState('')
  const band = useRef<HTMLDivElement>(null)
  useRubberBand(band)
  const subjects = useMemo(() => [...Map.groupBy(CATALOG, (c) => subjectOf(c.code))]
    .map(([subject, courses]) => ({ subject, courses: courses.toSorted((a, b) => a.code.localeCompare(b.code)) }))
    .sort((a, b) => a.subject.localeCompare(b.subject)), [])
  const shown = subjects.filter((s) => s.subject.startsWith(letter))
  return (
    <>
      <div ref={band}>
        <h1>All categories</h1>
        <p className="sub">Pick a letter to filter by course code.</p>
        <div className="letters" role="group" aria-label="Filter by first letter">
          {LETTERS.map((l) => (
            <button type="button" key={l} aria-pressed={letter === l} disabled={!subjects.some((s) => s.subject.startsWith(l))} onClick={() => setLetter(letter === l ? '' : l)}>{l}</button>
          ))}
        </div>
        <div className="subjects">
          {shown.map(({ subject, courses }) => (
            <details key={subject} className="subject">
              <summary><span className="chev"><Icon name="chevron" size={14} /></span><span className="subject-code">{subject}</span><span className="grow">{subjectName(subject)}</span><span className="small">{courses.length} {courses.length === 1 ? 'course' : 'courses'}</span></summary>
              {courses.map((c, i) => (
                <div className="subject-row" key={c.code} style={{ '--i': Math.min(i, LAST_STEP) } as CSSProperties}>
                  <span className="code">{c.code}</span>
                  <button type="button" className="title-btn grow" onClick={() => open(c.code)}>{c.title}</button>
                  <span className="small">{c.credits} credits</span>
                  <AddMenu course={c} />
                </div>
              ))}
            </details>
          ))}
        </div>
      </div>
      <CourseHelp />
    </>
  )
}
