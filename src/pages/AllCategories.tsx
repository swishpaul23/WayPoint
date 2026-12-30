import { useState } from 'react'
import { AddMenu } from '../components/AddMenu'
import { CourseHelp } from '../components/CourseHelp'
import { Icon } from '../components/Icon'
import { useCourse } from '../components/useCourse'
import { CATALOG } from '../data/catalog'
import { subjectOf } from '../engine/grades'

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
// "CS" and "ENG" exist only in the sample student's record, so they are not listed as subjects.
const SUBJECTS = [...Map.groupBy(CATALOG.filter((c) => !['CS', 'ENG'].includes(subjectOf(c.code))), (c) => subjectOf(c.code))]
  .map(([subject, courses]) => ({ subject, courses: courses.toSorted((a, b) => a.code.localeCompare(b.code)) }))
  .sort((a, b) => a.subject.localeCompare(b.subject))

export function AllCategories() {
  const { open } = useCourse()
  const [letter, setLetter] = useState('')
  const shown = SUBJECTS.filter((s) => s.subject.startsWith(letter))
  return (
    <>
      <div className="eyebrow">Course explorer</div>
      <h1>All categories</h1>
      <p className="sub">Pick a letter to filter by course code.</p>
      <div className="letters" role="group" aria-label="Filter by first letter">
        {LETTERS.map((l) => (
          <button type="button" key={l} aria-pressed={letter === l} disabled={!SUBJECTS.some((s) => s.subject.startsWith(l))} onClick={() => setLetter(letter === l ? '' : l)}>{l}</button>
        ))}
      </div>
      <div className="subjects">
        {shown.map(({ subject, courses }) => (
          <details key={subject} className="subject" open={letter !== ''}>
            <summary><span className="chev"><Icon name="chevron" size={14} /></span>{subject}<span className="small">{courses.length} {courses.length === 1 ? 'course' : 'courses'}</span></summary>
            {courses.map((c) => (
              <div className="subject-row" key={c.code}>
                <span className="code">{c.code}</span>
                <button type="button" className="title-btn grow" onClick={() => open(c.code)}>{c.title}</button>
                <span className="small">{c.credits} credits</span>
                <AddMenu course={c} />
              </div>
            ))}
          </details>
        ))}
      </div>
      <CourseHelp />
    </>
  )
}
