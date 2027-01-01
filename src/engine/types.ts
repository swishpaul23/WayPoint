// Rule format matches database/myAdvisor_database_design.md, section 2.
export type Filter = {
  subjects?: string[]
  level_min?: number
  level_max?: number
  courses?: string[]
  exclude?: string[]
  /** Courses that count as well, whatever their subject or level. */
  plus?: string[]
  /** Smallest course that counts. */
  units_min?: number
  exclude_subjects?: string[]
  /** WQB labels. Matches a course that carries any of them. */
  designations?: string[]
}

export type Rule =
  | { type: 'all' | 'any'; of: Rule[] }
  | { type: 'n_of'; n: number; of: Rule[] }
  | { type: 'course'; course: string; min_grade?: Grade; concurrent?: boolean }
  | { type: 'courses_from'; min_courses?: number; min_units?: number; filter: Filter; min_grade?: Grade
      /** How to say it, like "a Writing (W) course". */
      name?: string
      /** Courses from at least this many of the groups. One course stands for one group. */
      min_groups?: number; groups?: Filter[]
      /** "At least six must be taken at SFU." */
      at_sfu?: boolean
      /** "No more than one of these counts." */
      limits?: { filter: Filter; max_courses?: number; max_units?: number }[] }
  /** `max` closes a course to students with more units than that. */
  | { type: 'units'; min?: number; max?: number; filter?: Filter }
  | { type: 'gpa'; min: number; filter?: Filter }
  /** `program_units` is what the program asks for in total, so a new student isn't told this is done. */
  | { type: 'residency'; min_fraction: number; program_units: number; filter?: Filter }
  /** Open only to students in one of these programs, or to anyone at SFU when `programs` is left out.
      `admitted_from` and `admitted_to` are the first and last terms of admission that count. `name` is how to say it. */
  | { type: 'program'; programs?: string[]; name: string; admitted_from?: TermId; admitted_to?: TermId }
  /** Advice. Never passes or blocks anything. */
  | { type: 'note'; text: string }
  | { type: 'manual'; reason: string }

export type Grade = 'A+' | 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C+' | 'C' | 'C-' | 'D' | 'F'

/**
 * What a record can show besides a letter. P, CR and CC give credit but no GPA points. FD and N count as an F.
 * TR is credit SFU gave for an exam, such as A Levels.
 */
export type Mark = 'P' | 'CR' | 'CC' | 'TR' | 'FD' | 'N'

export type Status = 'met' | 'in_progress' | 'planned' | 'needs_advisor' | 'low_grade' | 'missing'

/** Terms use sortable ids: 2027-1 spring, 2027-4 summer, 2027-7 fall. */
export type TermId = string

export type Attempt = {
  code: string
  title: string
  credits: number
  /** null means the student has not placed the course in a term yet. */
  term: TermId | null
  state: 'completed' | 'enrolled' | 'draft'
  grade?: Grade | Mark
  /** WQB labels from the term it was taken. */
  designations?: string[]
  /** Missing means we don't know. */
  atSfu?: boolean
  /** Set by the engine: an earlier course may already hold this credit. */
  creditUnsure?: boolean
}

export type Course = {
  code: string
  title: string
  credits: number
  prereq?: Rule
  /** WQB labels it carries now. */
  designations?: string[]
  /** Terms SFU has listed it in, newest first. */
  terms?: TermId[]
  /** SFU lists prerequisites that aren't in the app as a rule yet. */
  unchecked?: boolean
}

/** One plain-language reason a rule is not simply met. */
export type Reason = { status: Status; text: string; course?: string }

export type Result = { status: Status; reasons: Reason[] }
