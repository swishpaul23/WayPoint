import { CATALOG, findCourse } from '../data/catalog'
import { checkPlacement, type Context } from '../engine/rules'
import { termName } from '../engine/terms'
import type { TermId } from '../engine/types'

export type Step = {
  /** Short chip: "I heard 3 things". */
  topic: string
  route: string
  /** Matches a data-guide attribute on the page. */
  target: string
  text: string
  /** Text to put in the question box when this step opens it. */
  draft?: string
}

const has = (text: string, ...words: string[]) => words.some((w) => new RegExp(`\\b${w}`, 'i').test(text))

/**
 * Turns what a student says into places to look. It matches keywords and asks the rules
 * engine. It never decides eligibility itself, and nothing is sent anywhere.
 */
export function findSteps(text: string, rules: Context, next: TermId): Step[] {
  const steps: Step[] = []
  const codes = [...new Set([...text.matchAll(/\b([a-z]{2,4})\s?(\d{3}w?)\b/gi)].map((m) => `${m[1]!.toUpperCase()} ${m[2]!.toUpperCase()}`))]
    .filter((c) => findCourse(c) || rules.attempts.some((a) => a.code === c))

  if (has(text, 'co-?op', 'work term', 'internship'))
    steps.push({ topic: 'Co-op term', route: '/app/plan', target: 'coop', text: `Doing co-op in ${termName(next)}? Mark the term here. It fits one more course beside co-op, up to 4 credits.` })

  if (codes.length >= 2) {
    const [a, b] = codes as [string, string]
    const issue = [a, b].map((code) => {
      const course = CATALOG.find((c) => c.code === code)
      return course && { code, ...checkPlacement(course, next, rules) }
    }).find((r) => r && r.light !== 'green')
    steps.push({
      topic: `${a} + ${b}`, route: '/app/plan', target: 'next-term',
      text: issue
        ? `Check ${issue.code} first: ${issue.reasons.map((r) => r.text).join('. ')}.`
        : `I found no prerequisite problem with ${a} and ${b} in ${termName(next)}. I can’t check seats or times.`,
    })
  } else if (codes[0]) {
    steps.push({ topic: codes[0], route: `/app/courses?q=${encodeURIComponent(codes[0])}`, target: 'search', text: `Open ${codes[0]} to see what it needs and what it unlocks.` })
  }

  if (has(text, 'spring', 'summer', 'fall', 'next term', 'next semester', 'what to take', 'schedule'))
    steps.push({ topic: `${termName(next)} courses`, route: '/app/plan', target: 'next-term', text: `This is your ${termName(next)} draft. Problems show under a course in red or yellow.` })
  if (has(text, 'graduat', 'requirement', 'left', 'major', 'minor', 'on track'))
    steps.push({ topic: 'What’s left', route: '/app/requirements?view=list', target: 'requirements', text: 'Everything left in your major and minor, with the reason beside anything that isn’t done.' })
  if (has(text, 'gpa', 'grade', 'marks?\\b', 'fail'))
    steps.push({ topic: 'Grades', route: '/app/requirements?view=grades', target: 'requirements', text: 'Your GPAs are here, with the lowest grade that still works for each course.' })
  if (has(text, 'elective', 'find a course', 'easy', 'interesting'))
    steps.push({ topic: 'Find a course', route: '/app/courses', target: 'search', text: 'Search by code or title, or browse what other students look up.' })
  if (has(text, 'advis', 'talk to', 'office hour', 'walk-?in', 'appointment'))
    steps.push({ topic: 'Ask an advisor', route: '/app/messages', target: 'composer', text: 'Write your question here and copy it. SFU’s advising pages are listed on this page.' })

  if (!steps.length && text.trim())
    steps.push({ topic: 'Ask an advisor', route: '/app/messages', target: 'composer', draft: text.trim(), text: 'I don’t have a page for that one. I put your words here so you can copy them and ask an SFU advisor.' })
  return steps
}
