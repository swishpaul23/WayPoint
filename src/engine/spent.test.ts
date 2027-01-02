import { beforeAll, describe, expect, it } from 'vitest'
import { findCourse, programsFor, setCatalog } from '../data/catalog'
import { DEMO_CATALOG } from '../demo/catalog'
import { auditAll, type AuditArea } from './audit'
import { autoPlan, stillNeeded } from './autoplan'
import { evaluate } from './rules'
import type { Attempt, Rule } from './types'

beforeAll(() => setCatalog(DEMO_CATALOG))

/** SFU gives no credit for HSCI 100 after BISC 101, and the Health Sciences minor asks for HSCI 100 by name. */
const noCredit = { 'HSCI 100': [{ blocked_by: { courses: ['BISC 101'] } }], 'HSCI 210': [{ blocked_by: { courses: ['HSCI 310'] }, only_if: 'on the same topic' }] }
const took = (code: string, more: Partial<Attempt> = {}): Attempt => ({ code, title: code, credits: 3, term: '2025-7', state: 'completed', grade: 'B', atSfu: true, designations: [], ...more })
const leaves = (a: AuditArea): AuditArea[] => (a.children.length ? a.children.flatMap(leaves) : [a])
const biology = (...attempts: Attempt[]) => auditAll(programsFor(['hsci-minor'], '2027-1', { 'hsci-minor': '2027-1' }), { attempts, noCredit })[0]!.areas.flatMap(leaves).find((a) => a.id === 'ld-bio')!
const why = 'SFU gives no credit for HSCI 100 after BISC 101. Ask an advisor what counts instead'

describe('a required course that would earn no credit', () => {
  it('says to ask, and why', () => {
    const a = biology(took('BISC 101'))
    expect(a.status).toBe('needs_advisor')
    expect(a.courses).toEqual([expect.objectContaining({ code: 'HSCI 100', status: 'needs_advisor', note: why })])
  })
  it('says the same while the other course is under way, or if they took both', () => {
    expect(biology(took('BISC 101', { state: 'enrolled', grade: undefined })).status).toBe('needs_advisor')
    expect(biology(took('BISC 101'), took('HSCI 100', { term: '2026-1' })).status).toBe('needs_advisor')
  })
  it('is still just missing with no such course, or one that was failed or only planned', () => {
    expect(biology().status).toBe('missing')
    expect(biology(took('BISC 101', { grade: 'F' })).status).toBe('missing')
    expect(biology(took('BISC 101', { state: 'draft', grade: undefined })).status).toBe('missing')
  })
  it('counts when it was taken first', () => expect(biology(took('HSCI 100'), took('BISC 101', { term: '2026-1' })).status).toBe('met'))
  it('leaves a choice alone while another course would do', () => {
    const c = (course: string): Rule => ({ type: 'course', course })
    const spent = (code: string) => (code.startsWith('HSCI') ? 'BISC 101' : undefined)
    expect(evaluate({ type: 'any', of: [c('HSCI 100'), c('BPK 105')] }, { attempts: [], spent }).status).toBe('missing')
    expect(evaluate({ type: 'any', of: [c('HSCI 100'), c('HSCI 130')] }, { attempts: [], spent }).status).toBe('needs_advisor')
    expect(evaluate({ type: 'all', of: [c('HSCI 100'), c('BPK 105')] }, { attempts: [], spent }).status).toBe('missing')
  })
  it('isn’t planned, but still counts as credits to go', () => {
    const programs = programsFor(['sfu-major', 'crim-ba', 'hsci-minor'], '2026-7', { 'hsci-minor': '2027-1', 'crim-ba': '2026-7' })
    const input = { programs, find: findCourse, overrides: {}, pinnedCoop: [], start: '2027-1', end: '2032-1', summers: false, coops: 0, ctx: { attempts: [took('BISC 101', { credits: 4 })], noCredit, programs: ['sfu-major', 'crim-ba', 'hsci-minor'], admitted: { sfu: '2026-7' } } }
    const plan = autoPlan(input)
    expect(plan.ok).toBe(true)
    expect(plan.attempts.map((a) => a.code)).not.toContain('HSCI 100')
    expect(plan.attempts.map((a) => a.code)).toContain('HSCI 130')
    expect(stillNeeded(input).map((t) => t.code)).toContain('HSCI 100')
  })
})
