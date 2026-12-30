import { createCatalogHandler } from '../server/catalog.js'
import { connect } from '../server/db.js'

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set')

export const GET = createCatalogHandler(connect(process.env.DATABASE_URL))
