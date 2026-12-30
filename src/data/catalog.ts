import type { Course, Rule } from '../engine/types'

// SAMPLE DATA from the Raylight mockups. Prerequisites are simplified and must not be
// used for real planning. Replace with the catalog API.

const need = (course: string): Rule => ({ type: 'course', course, min_grade: 'C-' })
const all = (...of: Rule[]): Rule => ({ type: 'all', of })
const any = (...of: Rule[]): Rule => ({ type: 'any', of })

/** Courses students can open and add in the explorer, in "most searched" order. */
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
export const POPULAR = EXPLORER.slice(0, 6)

/**
 * The mockups give the sample student "CS" codes but use real CMPT/MACM codes in the
 * explorer. This links the pairs that describe the same course.
 */
export const SAME_AS: Record<string, string> = {
  'CMPT 125': 'CS 125',
  'CMPT 225': 'CS 220',
  'MACM 101': 'CS 230',
}

const byCode = new Map(CATALOG.map((c) => [c.code, c]))
export const findCourse = (code: string): Course | undefined => byCode.get(code)
export const creditsOf = (code: string) => byCode.get(code)?.credits ?? 3
