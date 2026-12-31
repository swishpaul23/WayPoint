import type { Attempt, Grade, Mark, TermId } from '../engine/types'

export const CURRENT_TERM: TermId = '2026-7'

export type Profile = {
  name: string
  preferred: string
  studentNumber: string
  admitted: TermId
  graduation: TermId | ''
  /** Units from another school or exams that aren't in the course list, because we don't know which courses they are. */
  transferCredits: number
}

// SAMPLE STUDENT, for the demo without accounts. Maya is not a real person and her grades are made up.
// Her programs and courses are real, and are checked with the same rules as everyone else's.
export const SAMPLE_PROFILE: Profile = {
  name: 'Maya Chen',
  preferred: 'Maya',
  studentNumber: '301 456 789',
  admitted: '2024-7',
  graduation: '2028-7',
  transferCredits: 0,
}
export const SAMPLE_PROGRAMS = ['sfu-major', 'bus-major', 'bus-finance', 'cmpt-minor']
export const SAMPLE_ADMITTED: Record<string, TermId> = { beedie: '2024-7' }

const done = (term: TermId, rows: [string, string, number, Grade | Mark, string?][]): Attempt[] =>
  rows.map(([code, title, credits, grade, labels]) => ({ code, title, credits, term, state: 'completed', grade, atSfu: true, designations: labels?.split(' ') ?? [] }))
const as = (state: 'enrolled' | 'draft', term: TermId, rows: [string, string, number][]): Attempt[] =>
  rows.map(([code, title, credits]) => ({ code, title, credits, term, state }))

export const SAMPLE_ATTEMPTS: Attempt[] = [
  ...done('2024-7', [['BUS 201', 'Introduction to Business', 3, 'A-'], ['BUS 203', 'Professional Development - Launch', 1, 'P'], ['ECON 103', 'Principles of Microeconomics', 4, 'B+', 'Q B-Soc'], ['MATH 157', 'Calculus I for the Social Sciences', 3, 'B-', 'Q'], ['PHIL 100W', 'Knowledge and Reality', 3, 'B+', 'W B-Hum']]),
  ...done('2025-1', [['BUS 237', 'Introduction to Business Technology Management', 3, 'B'], ['BUS 272', 'Behaviour in Organizations', 3, 'A-'], ['ECON 105', 'Principles of Macroeconomics', 4, 'B', 'Q B-Soc'], ['BISC 100', 'Introduction to Biology', 4, 'B-', 'B-Sci'], ['CMPT 120', 'Introduction to Computing Science and Programming I', 3, 'A-', 'Q B-Sci']]),
  ...done('2025-7', [['BUS 217W', 'Critical Thinking in Business', 3, 'B+', 'W'], ['BUS 232', 'Business Statistics', 3, 'C+', 'Q'], ['BUS 251', 'Financial Accounting I', 3, 'B', 'Q'], ['CMPT 125', 'Introduction to Computing Science and Programming II', 3, 'B+', 'Q'], ['MACM 101', 'Discrete Mathematics I', 3, 'B-', 'Q B-Sci']]),
  // The D shows how a low grade is explained and what it blocks.
  ...done('2026-1', [['BUS 207', 'Managerial Economics', 3, 'B', 'Q'], ['BUS 240', 'Introduction to Innovation', 3, 'A-', 'B-Soc'], ['BUS 254', 'Managerial Accounting I', 3, 'D', 'Q'], ['CMPT 225', 'Data Structures and Programming', 3, 'B', 'Q'], ['IS 101', 'Global Challenges of the 21st Century: An Introduction to International Studies', 3, 'A-', 'B-Hum B-Soc']]),
  ...as('enrolled', '2026-7', [['BUS 275', 'Business in a Sustainable Society', 3], ['BUS 343', 'Introduction to Marketing', 3], ['CMPT 354', 'Database Systems I', 3], ['CMNS 110', 'Introduction to Communication Studies', 3]]),
  ...as('draft', '2027-1', [['BUS 254', 'Managerial Accounting I', 3], ['BUS 360W', 'Business Communication', 4], ['CMPT 310', 'Introduction to Artificial Intelligence', 3]]),
]

export const DEGREE_CREDITS = 120
export const GRAD_GPA = 2

export const ADVISOR = { name: 'Dr. Elena Rivera', short: 'Dr. Rivera', initials: 'ER', reply: 'Usually replies within 1 business day' }

export const REGISTRATION_OPENS = 'January 11, 2027'

/** Fall 2026 meetings. Days: 0 Monday to 4 Friday. Times in minutes after midnight. */
export type Meeting = { code: string; section: string; room: string; days: number[]; start: number; end: number }
export const SCHEDULE: Meeting[] = [
  { code: 'BUS 275', section: 'D100', room: 'AQ 3005', days: [0, 2], start: 630, end: 710 },
  { code: 'BUS 343', section: 'D200', room: 'SSCB 9200', days: [1, 3], start: 750, end: 830 },
  { code: 'CMPT 354', section: 'D100', room: 'AQ 5018', days: [0, 2], start: 870, end: 950 },
  { code: 'CMNS 110', section: 'D100', room: 'WMC 3520', days: [4], start: 630, end: 800 },
]

export const COOP_COURSES = ['CO-OP 1 · Practicum I', 'CO-OP 2 · Practicum II', 'CO-OP 3 · Practicum III']

export type Message = { id: number; from: 'me' | 'them'; day: string; text: string; meta: string }
export const SAMPLE_MESSAGES: Message[] = [
  { id: 1, from: 'me', day: 'Monday, December 14', text: 'Hi Dr. Rivera, can I take BUS 254 and BUS 360W in the same term?', meta: '2:05 PM · Read' },
  { id: 2, from: 'them', day: 'Monday, December 14', text: 'Yes, plenty of students do. Just check your weekly workload before you register.', meta: 'Dr. Rivera · 3:40 PM' },
  { id: 3, from: 'them', day: 'Wednesday, December 16', text: 'Hi Maya! Spring registration is coming up. If you’re deciding between courses or want a second look at your plan, send me a message here.', meta: 'Dr. Rivera · 9:10 AM' },
]
