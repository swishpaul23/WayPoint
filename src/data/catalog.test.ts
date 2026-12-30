import { expect, it } from 'vitest'
import { leavesOf } from '../engine/audit'
import { findCourse } from './catalog'
import { PROGRAMS } from './sample'

it('lists every course a program requires, so each can be opened and added', () => {
  const required = PROGRAMS.flatMap((p) => leavesOf(p.areas)).flatMap((a) => a.required ?? [])
  expect(required.filter((code) => !findCourse(code))).toEqual([])
})
