import type { Program } from './audit'
import type { Attempt, Course, Grade, Rule, TermId } from './types'

// A made-up program and student, for tests only. The rules are simplified and don't match SFU's.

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

const need = (course: string): Rule => ({ type: 'course', course, min_grade: 'C-' })
const all = (...of: Rule[]): Rule => ({ type: 'all', of })
const any = (...of: Rule[]): Rule => ({ type: 'any', of })

export const EXPLORER: Course[] = [
  { code: 'CMPT 276', title: 'Intro to Software Engineering', credits: 3, description: 'Building software in a team, from requirements to testing.', topics: ['Requirements', 'Design patterns', 'Testing', 'Team project'], prereq: need('CMPT 225') },
  { code: 'CMPT 354', title: 'Database Systems I', credits: 3, description: 'Designing and querying relational databases.', topics: ['ER modelling', 'SQL', 'Normalization', 'Transactions'], prereq: all(need('CMPT 225'), need('MACM 101')) },
  { code: 'CMPT 225', title: 'Data Structures and Programming', credits: 3, description: 'Core data structures and how to choose between them.', topics: ['Lists, stacks, queues', 'Trees and heaps', 'Hash tables', 'Complexity'], prereq: all(need('CMPT 125'), need('MACM 101')) },
  { code: 'MACM 201', title: 'Discrete Mathematics II', credits: 3, description: 'Graphs, recurrences and further counting methods.', topics: ['Graph theory', 'Trees', 'Recurrences', 'Generating functions'], prereq: need('MACM 101') },
  { code: 'STAT 270', title: 'Probability and Statistics', credits: 3, description: 'Probability models and the basics of drawing conclusions from data.', topics: ['Probability', 'Distributions', 'Estimation', 'Hypothesis tests'], prereq: need('MATH 152') },
  { code: 'MACM 101', title: 'Discrete Mathematics I', credits: 3, description: 'The logic and counting behind computer science.', topics: ['Logic and proofs', 'Sets', 'Counting', 'Relations'] },
  { code: 'MACM 316', title: 'Numerical Analysis I', credits: 3, description: 'Solving maths problems approximately on a computer.', topics: ['Floating point', 'Root finding', 'Interpolation', 'Linear systems'], prereq: all(need('MATH 152'), need('MATH 232')) },
  { code: 'BUS 360W', title: 'Business Communication', credits: 4, description: 'Clear business writing and presenting.', topics: ['Audience analysis', 'Reports', 'Presentations', 'Revision'] },
  { code: 'ECON 103', title: 'Principles of Microeconomics', credits: 4, description: 'How households, firms and markets make choices.', topics: ['Supply and demand', 'Elasticity', 'Market structure', 'Policy'] },
  { code: 'BUS 312', title: 'Introduction to Finance', credits: 4, description: 'Valuing money over time, pricing risk and funding decisions.', topics: ['Time value', 'Bonds and stocks', 'Risk and return', 'Capital budgeting'], prereq: all(need('BUS 251'), need('ECON 103')) },
  { code: 'CRIM 101', title: 'Introduction to Criminology', credits: 3, description: 'How crime is defined, explained and responded to.', topics: ['Theories of crime', 'Justice system', 'Research methods', 'Policy'] },
  { code: 'BUS 315', title: 'Investments', credits: 4, description: 'How securities are priced and portfolios are built.', topics: ['Portfolio theory', 'Asset pricing', 'Fixed income', 'Performance'], prereq: need('BUS 312') },
  { code: 'BUS 251', title: 'Financial Accounting I', credits: 3 },
  { code: 'BUS 272', title: 'Behaviour in Organizations', credits: 3 },
  { code: 'CS 499', title: 'Capstone', credits: 3, prereq: need('CS 310') },
]

/** Known to the rules but only listed, not described. */
const OTHERS: Course[] = [
  // The sample programs require these, so they need to open and be added like any other.
  { code: 'CS 101', title: 'Intro to Computing', credits: 3 },
  { code: 'CS 120', title: 'Computing Science I', credits: 3 },
  { code: 'CS 125', title: 'Computing Science II', credits: 3 },
  { code: 'CS 220', title: 'Data Structures', credits: 3 },
  { code: 'CS 230', title: 'Discrete Structures', credits: 3 },
  { code: 'CS 250', title: 'Computer Architecture', credits: 3 },
  { code: 'CS 300', title: 'Operating Systems', credits: 3 },
  { code: 'CS 320', title: 'Databases', credits: 3 },
  { code: 'ECON 105', title: 'Macroeconomics', credits: 3 },
  { code: 'BISC 101', title: 'General Biology', credits: 4 },
  { code: 'BISC 102', title: 'General Biology', credits: 4 },
  { code: 'CMNS 110', title: 'Communication Studies', credits: 3 },
  { code: 'CMNS 130', title: 'Communication and Social Issues', credits: 3 },
  { code: 'MATH 151', title: 'Calculus I', credits: 3 },
  { code: 'MATH 152', title: 'Calculus II', credits: 3, prereq: need('MATH 151') },
  { code: 'MATH 232', title: 'Linear Algebra', credits: 3, prereq: need('MATH 151') },
  { code: 'CS 310', title: 'Algorithms', credits: 3, prereq: all(need('CS 220'), need('CS 230')) },
  { code: 'MATH 240', title: 'Applied Statistics', credits: 3, prereq: need('MATH 152') },
  { code: 'ENG 215', title: 'Technical Writing', credits: 3, prereq: any(need('ENG 101'), need('ENG 112')) },
  { code: 'CMPT 307', title: 'Data Structures and Algorithms', credits: 3, prereq: all(need('CMPT 225'), need('MACM 201')) },
  { code: 'CMPT 371', title: 'Data Communications and Networking', credits: 3, prereq: need('CMPT 225') },
  { code: 'CMPT 373', title: 'Software Development Methods', credits: 3, prereq: need('CMPT 276') },
  { code: 'CMPT 454', title: 'Database Systems II', credits: 3, prereq: need('CMPT 354') },
]

export const CATALOG: Course[] = [...EXPLORER, ...OTHERS]

export const SAME_AS: Record<string, string> = { 'CMPT 125': 'CS 125', 'CMPT 225': 'CS 220', 'MACM 101': 'CS 230' }
export const findCourse = (code: string): Course | undefined => CATALOG.find((c) => c.code === code)
