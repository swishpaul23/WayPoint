import { describe, expect, it } from 'vitest'
import type { Sql } from './db'
import { createFeedbackHandler, parseFeedback } from './feedback'

const send = (body: unknown, fail?: { code: string }) => {
  const saved: unknown[][] = []
  const sql = (async (_: TemplateStringsArray, ...values: unknown[]) => { if (fail) throw fail; saved.push(values) }) as unknown as Sql
  const req = new Request('http://x/api/feedback', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })
  return createFeedbackHandler(sql)(req).then((r) => ({ status: r.status, saved }))
}

describe('feedback', () => {
  it('saves a trimmed message, with or without an email', async () => {
    expect(await send({ message: ' Hi ' })).toEqual({ status: 201, saved: [['Hi', null]] })
    expect(await send({ message: 'Hi', email: ' a@b.ca ' })).toEqual({ status: 201, saved: [['Hi', 'a@b.ca']] })
  })
  it.each([['nothing', {}], ['only spaces', { message: '  ' }], ['too long', { message: 'x'.repeat(2001) }], ['a bad email', { message: 'Hi', email: 'nope' }], ['not JSON', '{'], ['null', 'null']])(
    'turns away %s', async (_, body) => { expect(await send(body)).toEqual({ status: 400, saved: [] }) })
  it('drops what a bot sends', async () => {
    expect(await send({ message: 'Buy', website: 'http://spam' })).toEqual({ status: 201, saved: [] })
  })
  it('says when the hourly limit is reached', async () => {
    expect((await send({ message: 'Hi' }, { code: 'WP004' })).status).toBe(429)
  })
  it('removes characters the database can’t hold', () => {
    expect(parseFeedback(JSON.stringify({ message: 'a\0b' }))?.message).toBe('ab')
  })
})
