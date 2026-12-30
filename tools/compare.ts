import { fromTranscript, type Transcript } from '../src/account/transcript'
import { auditAll, type AuditArea } from '../src/engine/audit'
import type { NoCredit } from '../src/engine/credit'
import { ALL_GRADES } from '../src/engine/grades'
import { toPrograms, type StoredProgram } from '../src/engine/requirements'
import { termName } from '../src/engine/terms'
import type { Attempt, Status, TermId } from '../src/engine/types'

/** What `python -m compare` saves. */
export type Input = {
  transcript: Omit<Transcript, 'attempts'> & { attempts: (Transcript['attempts'][number] & { designations: string[] })[] }
  /** Test and transfer courses, from the Progress Report. */
  transferred: { code: string; title: string; units: number; designations: string[]; term: TermId; grade: string }[]
  unlabelled: string[]
  programs: string[]
  no_credit: Record<string, NoCredit[]>
  no_degree_units: string[]
}

export type Row = { id: string; name: string; status: Status; courses: string[]; reasons: string[] }
export type Report = { programs: { name: string; rows: Row[] }[]; checks: string[] }

export function compare(input: Input, stored: Record<string, StoredProgram>): Report {
  const t = input.transcript
  const read = fromTranscript(t, termOn(t))
  const labels = new Map(t.attempts.map((a) => [`${a.code}|${a.term}`, a.designations]))
  // The transcript lists only courses taken at SFU. Transfer credit is a single total.
  const taken = read.attempts.map((a): Attempt => ({ ...a, atSfu: true, designations: labels.get(`${a.code}|${a.term}`) ?? [] }))
  const moved = input.transferred.map((c): Attempt => ({
    code: c.code, title: c.title, credits: c.units, term: c.term, state: 'completed', atSfu: false, designations: c.designations,
    // An unfamiliar mark still means SFU gave credit.
    grade: ALL_GRADES.find((g) => g === c.grade) ?? 'CR',
  }))
  const attempts = [...taken, ...moved]
  const named = moved.reduce((n, a) => n + a.credits, 0)
  const unnamed = Math.max(0, read.transferCredits - named)
  const audited = auditAll(input.programs.flatMap((c) => toPrograms(stored[c]!)), {
    attempts, programs: input.programs, admitted: { sfu: read.admitted }, transferCredits: unnamed,
    noCredit: input.no_credit, noDegreeUnits: input.no_degree_units,
  })
  const leaves = (a: AuditArea): AuditArea[] => (a.children.length ? a.children.flatMap(leaves) : [a])
  return {
    programs: audited.map((p) => ({
      name: input.programs.some((c) => `${c}:wqb` === p.id) ? `${stored[p.id.replace(':wqb', '')]!.name}: ${p.name}` : p.name,
      rows: p.areas.flatMap(leaves).map((a) => ({
        id: `${p.id}/${a.id}`, name: a.name, status: a.status, reasons: a.reasons.map((r) => r.text),
        courses: a.courses.filter((c) => c.status !== 'missing').map((c) => (c.grade ? `${c.code} (${c.grade})` : `${c.code} (no grade yet)`)),
      })),
    })),
    checks: [
      ...read.checks,
      ...(unnamed ? [`${unnamed} transfer or test units count toward your totals only, because we don’t know which courses they stand for. Those courses show as missing here.`] : []),
      ...(named > read.transferCredits ? [`Your Progress Report lists ${named} test and transfer units, but your transcript shows ${read.transferCredits}. Check that both are from the same day.`] : []),
      ...(input.unlabelled.length ? [`SFU’s course list doesn’t give labels for ${[...new Set(input.unlabelled)].join(', ')}. They count here without any writing, quantitative or breadth label.`] : []),
    ],
  }
}

/** The term the transcript was printed in, so older courses with no grade can be pointed out. */
function termOn(t: Input['transcript']): TermId {
  if (!t.issued) return t.attempts.map((a) => a.term).sort().at(-1)!
  const [year, month] = t.issued.split('-').map(Number)
  return `${year}-${month! < 5 ? 1 : month! < 9 ? 4 : 7}`
}

const SAYS: Record<Status, string> = {
  met: 'Done', in_progress: 'In progress', planned: 'Planned', needs_advisor: 'Ask an advisor', low_grade: 'Grade too low', missing: 'Not done',
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function page(report: Report, first: TermId): string {
  const row = (r: Row) => `<fieldset data-id="${esc(r.id)}" data-ours="${r.status}"><legend>${esc(r.name)}</legend>
<p><strong class="${r.status}">Our rules say: ${SAYS[r.status]}</strong></p>
${r.courses.length ? `<p>${esc(r.courses.join(', '))}</p>` : ''}${r.reasons.length ? `<ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
<p class="pick"><span>SFU’s report says:</span>${[['yes', 'Satisfied'], ['no', 'Not satisfied'], ['none', 'Can’t find it']].map(([v, l]) => `<label><input type="radio" name="${esc(r.id)}" value="${v}"> ${l}</label>`).join('')}</p></fieldset>`
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Compare with your Progress Report</title><style>
:root{color-scheme:light dark;--line:light-dark(#d9dce1,#3a3f47);--muted:light-dark(#59616b,#a3abb5);--ok:light-dark(#1a6b43,#6fce9e);--bad:light-dark(#a3341f,#f09a86);--bar:light-dark(#f5f6f8,#1f2329)}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:light-dark(#1b1f24,#e8eaed);background:light-dark(#fff,#15181c)}
main{max-width:760px;margin:0 auto;padding:24px 16px 160px}h1{font-size:28px;line-height:1.2}h2{font-size:20px;margin:40px 0 8px}p{margin:4px 0}ul{margin:4px 0;padding-left:20px;color:var(--muted)}
fieldset{border:0;border-top:1px solid var(--line);margin:0;padding:16px 0}legend{float:left;width:100%;font-weight:600;font-size:17px;padding:0}legend+*{clear:both}
.met{color:var(--ok)}.missing,.low_grade{color:var(--bad)}.pick{display:flex;flex-wrap:wrap;gap:4px 20px;margin-top:8px}.pick span{color:var(--muted)}label{padding:4px 0;cursor:pointer}
footer{position:fixed;inset:auto 0 0;background:var(--bar);border-top:1px solid var(--line);padding:12px 16px}footer div{max-width:728px;margin:0 auto;display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center}
button{font:inherit;min-height:44px;padding:8px 16px;border:1px solid var(--line);border-radius:6px;background:transparent;color:inherit;cursor:pointer}:focus-visible{outline:2px solid currentColor;outline-offset:2px}textarea{width:100%;height:96px;font:14px/1.4 ui-monospace,monospace}[hidden]{display:none!important}
</style></head><body><main><h1>Compare with your Progress Report</h1>
<p><strong>This page has your grades in it, so don’t share it.</strong> Open SFU’s report beside it. For each requirement, pick what SFU says, then copy the result at the bottom. The copied text has no courses or grades.</p>
<p>These are the Spring 2027 rules. You started in ${esc(termName(first))}, so SFU may be holding you to an older calendar, and some differences may come from that.</p>
${report.checks.length ? `<h2>Know before you compare</h2><ul>${report.checks.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
${report.programs.map((p) => `<h2>${esc(p.name)}</h2>${p.rows.map(row).join('')}`).join('')}
</main><footer><div><button type="button">Copy the result</button><span role="status">Nothing picked yet</span><textarea readonly hidden aria-label="Result to copy"></textarea></div></footer>
<script>${SUMMARY}
const all=[...document.querySelectorAll('fieldset')],status=document.querySelector('[role=status]'),box=document.querySelector('textarea');
const KEY='compare-picks',load=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{}}catch{return {}}};
const picks=()=>all.map(f=>({id:f.dataset.id,ours:f.dataset.ours,sfu:f.querySelector('input:checked')?.value}));
const count=()=>{const n=picks().filter(p=>p.sfu).length;status.textContent=n?n+' of '+all.length+' picked':'Nothing picked yet'};
const kept=load();all.forEach(f=>{const i=[...f.querySelectorAll('input')].find(i=>i.value===kept[f.dataset.id]);if(i)i.checked=true});count();
document.addEventListener('change',()=>{count();try{localStorage.setItem(KEY,JSON.stringify(Object.fromEntries(picks().filter(p=>p.sfu).map(p=>[p.id,p.sfu]))))}catch{}});
document.querySelector('button').addEventListener('click',async()=>{box.value=summary(picks());try{await navigator.clipboard.writeText(box.value);status.textContent='Copied. Paste it in the chat'}catch{box.hidden=false;box.select();status.textContent='Copy the text below'}});
</script></body></html>`
}

/** Runs in the page. Requirement names and results only, never courses, grades or GPAs. A low grade is just "not done". */
export const SUMMARY = `function summary(picks){
const say={met:'done',in_progress:'in progress',planned:'planned',needs_advisor:'ask an advisor'},past=['met'],moving=['met','in_progress','planned'];
const bad=picks.filter(p=>p.sfu==='no'&&past.includes(p.ours)),strict=picks.filter(p=>p.sfu==='yes'&&!moving.includes(p.ours)),none=picks.filter(p=>p.sfu==='none'),left=picks.filter(p=>!p.sfu);
const same=picks.length-bad.length-strict.length-none.length-left.length,list=(t,ps)=>t+': '+ps.length+ps.map(p=>'\\n  '+p.id+' (ours: '+(say[p.ours]||'not done')+')').join('');
return ['Same: '+same,list('We say done, SFU says not',bad),list('SFU says done, we do not',strict),list('Not on the report',none),'Not picked: '+left.length].join('\\n')}`
