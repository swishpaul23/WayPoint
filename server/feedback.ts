import type { Sql } from './db.js'

const MAX_BODY = 20_000
const json = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Checks what the form sent. Null means it can't be saved. */
export function parseFeedback(raw: string): { message: string; email: string | null; bot: boolean } | null {
  if (raw.length > MAX_BODY) return null
  let v: unknown
  try { v = JSON.parse(raw) } catch { return null }
  const { message, email = '', website = '' } = (v ?? {}) as Record<string, unknown>
  if (typeof message !== 'string' || typeof email !== 'string') return null
  // Postgres text can't hold a null character.
  const text = message.replaceAll('\0', '').trim()
  const reply = email.trim()
  if (!text || text.length > 2000) return null
  if (reply && (reply.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reply) || reply.includes('\0'))) return null
  // People never see the "website" box, so only a bot fills it in.
  return { message: text, email: reply || null, bot: website !== '' }
}

/** Builds POST /api/feedback. Needs no sign-in. */
export const createFeedbackHandler = (sql: Sql) => async (req: Request): Promise<Response> => {
  try {
    const sent = parseFeedback(await req.text())
    if (!sent) return json(400, { error: 'invalid' })
    if (!sent.bot) await sql`SELECT student.send_feedback(${sent.message}, ${sent.email})`
    return json(201, {})
  } catch (e) {
    const code = (e as { code?: unknown }).code
    if (code === 'WP004') return json(429, { error: 'busy' })
    // Only the kind of error, never what was written.
    console.error('api/feedback failed', typeof code === 'string' ? code : (e as Error).name)
    return json(500, { error: 'server' })
  }
}
