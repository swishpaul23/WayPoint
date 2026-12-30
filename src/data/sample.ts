import type { Program } from '../engine/audit'
import type { Attempt, Grade, TermId } from '../engine/types'

// SAMPLE DATA from the Raylight mockups. Maya is not a real student. Grades are made up.

export const CURRENT_TERM: TermId = '2026-7'

export type Profile = {
  name: string
  preferred: string
  studentNumber: string
  program: string
  admitted: TermId
  graduation: TermId | ''
  /** From another school or exams. One total, because the transcript doesn't list them by course. */
  transferCredits: number
}

export const SAMPLE_PROFILE: Profile = {
  name: 'Maya Chen',
  preferred: 'Maya',
  studentNumber: '301 456 789',
  program: 'Computer science, B.S.',
  admitted: '2024-7',
  graduation: '2028-1',
  transferCredits: 0,
}

const done = (term: TermId, rows: [string, string, Grade][]): Attempt[] =>
  rows.map(([code, title, grade]) => ({ code, title, credits: 3, term, state: 'completed', grade }))
const as = (state: 'enrolled' | 'draft', term: TermId, rows: [string, string][]): Attempt[] =>
  rows.map(([code, title]) => ({ code, title, credits: 3, term, state }))

export const SAMPLE_ATTEMPTS: Attempt[] = [
  ...done('2024-7', [['CS 101', 'Intro to Computing', 'A-'], ['ENGL 100', 'Academic Writing', 'B+'], ['GEOG 100', 'Human Geography', 'B'], ['STAT 100', 'Chance and Data', 'A-'], ['FAN 101', 'Learning Strategies', 'A']]),
  ...done('2025-1', [['CS 120', 'Computing Science I', 'B+'], ['MATH 100', 'Precalculus', 'B'], ['BIOL 101', 'General Biology', 'B-'], ['HIST 101', 'Canada to 1867', 'B+'], ['SA 150', 'Sociology', 'A-']]),
  ...done('2025-7', [['CS 125', 'Computing Science II', 'B+'], ['MATH 151', 'Calculus I', 'B-'], ['PHYS 120', 'Mechanics', 'C+'], ['PSYC 100', 'Psychology I', 'A-'], ['ENG 101', 'Composition', 'B+']]),
  ...done('2026-1', [['CS 220', 'Data Structures', 'B'], ['CS 230', 'Discrete Structures', 'B-'], ['MATH 152', 'Calculus II', 'C+'], ['ECON 105', 'Macroeconomics', 'B'], ['ENG 112', 'Literature', 'B+']]),
  // The D shows how a low grade is explained and what it blocks.
  ...done('2026-4', [['CS 250', 'Computer Architecture', 'B'], ['MATH 232', 'Linear Algebra', 'D'], ['CMNS 110', 'Communication Studies', 'A-'], ['PHIL 105', 'Critical Thinking', 'B+']]),
  ...as('enrolled', '2026-7', [['CS 300', 'Operating Systems'], ['CS 320', 'Databases'], ['MATH 242', 'Analysis I'], ['CMNS 253', 'Media and Society']]),
  ...as('draft', '2027-1', [['CS 310', 'Algorithms'], ['MATH 240', 'Applied Statistics'], ['ENG 215', 'Technical Writing']]),
]

export const DEGREE_CREDITS = 120
export const GRAD_GPA = 2

export const PROGRAMS: Program[] = [
  {
    id: 'cs-major', name: 'Computer Science major', short: 'Computer Science', calendarTerm: '2024-7',
    areas: [
      {
        id: 'core', name: 'Core requirements',
        children: [
          { id: 'core-lower', name: 'Lower division', credits: 18, minGrade: 'C-', required: ['CS 101', 'CS 120', 'CS 125', 'CS 220', 'CS 230', 'CS 250'] },
          {
            id: 'core-upper', name: 'Upper division', credits: 24, minGrade: 'C-',
            filter: { subjects: ['CS', 'CMPT'], level_min: 300 }, required: ['CS 300', 'CS 310', 'CS 320', 'CS 499'],
            rule: { type: 'manual', reason: 'Your other upper division courses must come from the department’s list, which isn’t loaded yet' },
          },
        ],
      },
      { id: 'math', name: 'Math & science', credits: 18, minGrade: 'C-', filter: { subjects: ['MATH', 'MACM', 'PHYS'] }, required: ['MATH 151', 'MATH 152', 'MATH 232'] },
      { id: 'gened', name: 'General education', credits: 36, filter: { subjects: ['ENG', 'ENGL', 'PSYC', 'HIST', 'CMNS', 'GEOG', 'STAT'] } },
      { id: 'electives', name: 'Electives', credits: 24, takesRest: true },
    ],
  },
  {
    id: 'bus-minor', name: 'Business minor', short: 'Business', calendarTerm: '2024-7',
    areas: [
      { id: 'bus-lower', name: 'Lower division', credits: 9, minGrade: 'C-', required: ['ECON 105', 'BUS 251', 'BUS 272'] },
      { id: 'bus-upper', name: 'Upper division', credits: 6, minGrade: 'C-', required: ['BUS 312', 'BUS 360W'] },
    ],
  },
]

export const ADVISOR = { name: 'Dr. Elena Rivera', short: 'Dr. Rivera', initials: 'ER', reply: 'Usually replies within 1 business day' }

export const REGISTRATION_OPENS = 'January 11, 2027'

/** Fall 2026 meetings. Days: 0 Monday to 4 Friday. Times in minutes after midnight. */
export type Meeting = { code: string; section: string; room: string; days: number[]; start: number; end: number }
export const SCHEDULE: Meeting[] = [
  { code: 'CS 300', section: 'D100', room: 'AQ 3005', days: [0, 2], start: 630, end: 710 },
  { code: 'CS 320', section: 'D200', room: 'SSCB 9200', days: [1, 3], start: 750, end: 830 },
  { code: 'MATH 242', section: 'D100', room: 'AQ 5018', days: [0, 2], start: 870, end: 950 },
  { code: 'CMNS 253', section: 'D100', room: 'WMC 3520', days: [4], start: 630, end: 800 },
]

export const COOP_COURSES = ['CO-OP 1 · Practicum I', 'CO-OP 2 · Practicum II', 'CO-OP 3 · Practicum III']

export type Message = { id: number; from: 'me' | 'them'; day: string; text: string; meta: string }
export const SAMPLE_MESSAGES: Message[] = [
  { id: 1, from: 'me', day: 'Monday, December 14', text: 'Hi Dr. Rivera, can I take CS 310 and MATH 240 in the same term?', meta: '2:05 PM · Read' },
  { id: 2, from: 'them', day: 'Monday, December 14', text: 'Yes, plenty of students do. Just check your weekly workload before you register.', meta: 'Dr. Rivera · 3:40 PM' },
  { id: 3, from: 'them', day: 'Wednesday, December 16', text: 'Hi Maya! Spring registration is coming up. If you’re deciding between courses or want a second look at your plan, send me a message here.', meta: 'Dr. Rivera · 9:10 AM' },
]
