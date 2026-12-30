import { connect } from '../server/db.js'
import { createHandler } from '../server/handler.js'

function env(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

const handle = createHandler(env('VITE_SUPABASE_URL'), connect(env('DATABASE_URL')))

export const GET = handle
export const PUT = handle
export const DELETE = handle
