// Rule format matches database/myAdvisor_database_design.md, section 2.
export type Filter = {
  subjects?: string[]
  level_min?: number
  level_max?: number
  courses?: string[]
  exclude?: string[]
}

export type Rule =
  | { type: 'all' | 'any'; of: Rule[] }
  | { type: 'n_of'; n: number; of: Rule[] }
  | { type: 'course'; course: string; min_grade?: Grade; concurrent?: boolean }
  | { type: 'courses_from'; min_courses?: number; min_units?: number; filter: Filter; min_grade?: Grade }
  | { type: 'units'; min: number; filter?: Filter }
  | { type: 'gpa'; min: number; filter?: Filter }
  | { type: 'manual'; reason: string }

export type Grade = 'A+' | 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C+' | 'C' | 'C-' | 'D' | 'F'

/** What a transcript can show besides a letter. P, CR and CC give credit but no GPA points. FD and N count as an F. */
export type Mark = 'P' | 'CR' | 'CC' | 'FD' | 'N'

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
}

export type Course = {
  code: string
  title: string
  credits: number
  description?: string
  topics?: string[]
  prereq?: Rule
}

/** One plain-language reason a rule is not simply met. */
export type Reason = { status: Status; text: string; course?: string }

export type Result = { status: Status; reasons: Reason[] }
