import { AuthClient } from '@supabase/auth-js'
import type { Me, StudentRecord } from '../../server/record'
import type { Transcript } from './transcript'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

/** Without these settings the app runs as a demo on sample data. */
export const hasAccounts = Boolean(url && key)

// Only the sign-in part of Supabase. The browser has no way to reach the database directly.
export const auth = hasAccounts
  ? new AuthClient({
      url: `${url!.replace(/\/$/, '')}/auth/v1`,
      headers: { apikey: key! },
      storageKey: 'waypoint.session',
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    })
  : null

export class ApiError extends Error {
  constructor(readonly status: number, readonly reason: string) { super(reason) }
}

async function token(): Promise<string> {
  const { data, error } = await auth!.getSession()
  if (error?.name === 'AuthRetryableFetchError') throw error // offline, not signed out
  if (!data.session) throw new ApiError(401, 'signed-out')
  return data.session.access_token
}

async function call<T>(method: string, body?: unknown): Promise<T> {
  const text = body === undefined ? undefined : JSON.stringify(body)
  const res = await fetch('/api/me', {
    method, body: text,
    headers: { Authorization: `Bearer ${await token()}`, ...(text && { 'Content-Type': 'application/json' }) },
    // Lets a last save finish after the tab closes. Browsers cap these requests at 64 KB.
    keepalive: !!text && text.length < 60_000,
  })
  const reply = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new ApiError(res.status, reply.error ?? 'server')
  return reply as T
}

/** Sends the PDF to be read. It isn't kept, and nothing is saved until the student confirms. */
export async function readTranscript(file: File, signal: AbortSignal, onSent: (share: number) => void): Promise<Transcript> {
  const bearer = await token()
  // fetch can't report how much of a file has been sent, so this one call uses XMLHttpRequest.
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const req = new XMLHttpRequest()
    req.open('POST', '/api/upload')
    req.setRequestHeader('Authorization', `Bearer ${bearer}`)
    req.setRequestHeader('Content-Type', 'application/pdf')
    req.upload.onprogress = (e) => { if (e.lengthComputable) onSent(e.loaded / e.total) }
    req.upload.onload = () => onSent(1)
    req.onerror = () => reject(new Error('network'))
    req.onabort = () => reject(signal.reason)
    req.onload = () => {
      let reply: Partial<Transcript> & { error?: string } = {}
      try { reply = JSON.parse(req.responseText) } catch { /* handled below */ }
      if (req.status < 200 || req.status > 299) return reject(new ApiError(req.status, req.status === 413 ? 'too_large' : (reply.error ?? 'server')))
      if (!reply.attempts) return reject(new ApiError(req.status, 'server'))
      resolve(reply as Transcript)
    }
    signal.addEventListener('abort', () => req.abort(), { once: true })
    req.send(file)
  })
}

export const loadMe = () => call<Me>('GET')
export const saveMe = (record: StudentRecord, version: number) => call<{ version: number }>('PUT', { record, version }).then((r) => r.version)
export const deleteMe = () => call<unknown>('DELETE')
