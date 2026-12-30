import { AuthClient } from '@supabase/auth-js'
import type { Me, StudentRecord } from '../../server/record'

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

async function call<T>(method: string, body?: unknown): Promise<T> {
  const { data, error } = await auth!.getSession()
  if (error?.name === 'AuthRetryableFetchError') throw error // offline, not signed out
  if (!data.session) throw new ApiError(401, 'signed-out')
  const text = body === undefined ? undefined : JSON.stringify(body)
  const res = await fetch('/api/me', {
    method, body: text,
    headers: { Authorization: `Bearer ${data.session.access_token}`, ...(text && { 'Content-Type': 'application/json' }) },
    // Lets a last save finish after the tab closes. Browsers cap these requests at 64 KB.
    keepalive: !!text && text.length < 60_000,
  })
  const reply = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new ApiError(res.status, reply.error ?? 'server')
  return reply as T
}

export const loadMe = () => call<Me>('GET')
export const saveMe = (record: StudentRecord, version: number) => call<{ version: number }>('PUT', { record, version }).then((r) => r.version)
export const deleteMe = () => call<unknown>('DELETE')
