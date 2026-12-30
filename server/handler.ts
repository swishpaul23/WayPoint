import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { load, remove, save, Stale, type Sql } from './db.js'
import { BadRecord, parseRecord } from './record.js'

const MAX_BODY = 200_000

class Unauthorized extends Error {}

const json = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Builds the /api/me handler. The student is always the one named in the verified token. */
export function createHandler(supabaseUrl: string, sql: Sql) {
  const issuer = `${supabaseUrl.replace(/\/$/, '')}/auth/v1`
  const keys: JWTVerifyGetKey = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))

  async function subject(req: Request): Promise<string> {
    const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
    if (!token) throw new Unauthorized()
    try {
      const { payload } = await jwtVerify(token, keys, { issuer, audience: 'authenticated', algorithms: ['ES256', 'RS256'] })
      if (!payload.sub) throw new Unauthorized()
      return payload.sub
    } catch (e) {
      // A key fetch that fails is our problem, not a bad token, so let it surface as a 500.
      if (e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout) && e.code !== 'ERR_JOSE_GENERIC') throw new Unauthorized()
      throw e
    }
  }

  async function body(req: Request): Promise<{ version: number; record: unknown }> {
    const raw = await req.text()
    if (raw.length > MAX_BODY) throw new BadRecord('request is too large')
    let v: unknown
    try { v = JSON.parse(raw) } catch { throw new BadRecord('request is not JSON') }
    const b = v as { version?: unknown; record?: unknown } | null
    if (!b || !Number.isInteger(b.version)) throw new BadRecord('version is missing')
    return { version: b.version as number, record: b.record }
  }

  return async function handle(req: Request): Promise<Response> {
    try {
      const sub = await subject(req)
      switch (req.method) {
        case 'GET':
          return json(200, await load(sql, sub))
        case 'PUT': {
          const { version, record } = await body(req)
          return json(200, { version: await save(sql, sub, version, parseRecord(record)) })
        }
        case 'DELETE':
          await remove(sql, sub)
          return json(200, {})
        default:
          return json(405, { error: 'method' })
      }
    } catch (e) {
      const code = (e as { code?: unknown }).code
      if (e instanceof Unauthorized) return json(401, { error: 'signed-out' })
      if (e instanceof BadRecord) return json(400, { error: 'invalid', message: e.message })
      if (e instanceof Stale) return json(409, { error: 'stale' })
      if (code === 'WP001') return json(403, { error: 'not-allowed' })
      if (code === 'WP002') return json(403, { error: 'not-student' })
      // Only the kind of error. Database messages can quote a student's grades or name.
      console.error('api/me failed', req.method, typeof code === 'string' ? code : (e as Error).name)
      return json(500, { error: 'server' })
    }
  }
}
