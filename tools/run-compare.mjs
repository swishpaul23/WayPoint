// Second half of `python -m compare`: runs the app's own rules engine on ingestion/out/compare/record.json.
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { runnerImport } from 'vite'

const folder = 'ingestion/out/compare'
const input = JSON.parse(readFileSync(`${folder}/record.json`, 'utf8'))
const drafts = `ingestion/programs/drafts/${input.rules}`
const [year, season] = input.rules.split('-')
const calendar_term = `${year}-${{ spring: 1, summer: 4, fall: 7 }[season]}`
const stored = Object.fromEntries(readdirSync(drafts).map((f) => JSON.parse(readFileSync(`${drafts}/${f}`, 'utf8'))).map((d) => [d.code, { ...d, calendar_term }]))

const { module } = await runnerImport('./tools/compare.ts', { configFile: false, logLevel: 'error' })
const report = module.compare(input, stored)
rmSync(`${folder}/report.html`, { force: true })
writeFileSync(`${folder}/report.html`, module.page(report, input.transcript.first_term), { mode: 0o600 })
const rows = report.programs.flatMap((p) => p.rows)
console.log(`Checked ${rows.length} requirements.`)
