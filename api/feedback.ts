import { connect } from '../server/db.js'
import { createFeedbackHandler } from '../server/feedback.js'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set')

export const POST = createFeedbackHandler(connect(url))
