import { describe, expect, it } from 'vitest'
import { gpa, levelOf } from './grades'
import { evaluate, statusOf } from './rules'
import type { Attempt } from './types'

const a = (extra: Partial<Attempt>): Attempt => ({ code: 'BUS 251', title: '', credits: 3, term: '2023-7', state: 'completed', atSfu: true, ...extra })

describe('marks that stand for a grade', () => {
  it('counts a Fall 2023 P as a C-, and no higher', () => {
    expect(statusOf(a({ grade: 'P' }), 'C-')).toBe('met')
    expect(statusOf(a({ grade: 'P' }), 'B')).toBe('needs_advisor')
  })
  it('asks about a P from any other term or school', () => {
    expect(statusOf(a({ grade: 'P', term: '2024-1' }), 'C-')).toBe('needs_advisor')
    expect(statusOf(a({ grade: 'P', atSfu: false }), 'C-')).toBe('needs_advisor')
  })
  it('counts a Fall 2023 CR as a D', () => {
    expect(statusOf(a({ grade: 'CR' }), 'C-')).toBe('low_grade')
    expect(statusOf(a({ grade: 'CR' }))).toBe('met')
    expect(statusOf(a({ grade: 'CR', term: '2024-1' }), 'C-')).toBe('needs_advisor')
  })
  it('counts exam credit where a C- is needed, but not a B', () => {
    const credit = a({ grade: 'TR', atSfu: false })
    expect(evaluate({ type: 'course', course: 'BUS 251', min_grade: 'C-' }, { attempts: [credit] }).status).toBe('met')
    expect(statusOf(credit, 'B')).toBe('needs_advisor')
  })
})

describe('transfer courses', () => {
  it('stay out of the SFU GPA', () => {
    expect(gpa([a({ grade: 'C' }), a({ code: 'BUS 254', grade: 'A', atSfu: false })])).toBe(2)
    expect(gpa([a({ grade: 'A', atSfu: false })])).toBeNull()
  })
  it('have a level even when SFU has no matching course', () => {
    expect(['BISC 1XX', 'BUS 3XX', 'BUS 360W', 'BISC 1XX (2)'].map(levelOf)).toEqual([100, 300, 360, 100])
  })
})
