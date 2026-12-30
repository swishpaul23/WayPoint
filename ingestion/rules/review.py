"""One page to compare each draft with SFU's wording. Approving copies SQL for Supabase's SQL Editor."""
from __future__ import annotations  # macOS ships Python 3.9

import json
from html import escape

from courses.shape import term_code

from .say import say


def page(term: str, found: dict[str, dict], texts: dict[str, str]) -> str:
    flagged = {k: d for k, d in found.items() if "reading" in d}
    plain = {k: d for k, d in found.items() if k not in flagged}
    rules = {k: d["rule"] for k, d in found.items()}
    return (
        PAGE.replace("{{term}}", escape(term))
        .replace("{{flagged_count}}", str(len(flagged)))
        .replace("{{plain_count}}", str(len(plain)))
        .replace("{{flagged}}", "".join(_card(k, d, texts[k]) for k, d in flagged.items()))
        .replace("{{plain}}", "".join(_card(k, d, texts[k]) for k, d in plain.items()))
        # "<" can't appear raw, or a rule could close the script tag.
        .replace("{{data}}", json.dumps({"term": term_code(term), "name": term, "rules": rules}).replace("<", "\\u003c"))
    )


def _card(code: str, draft: dict, text: str) -> str:
    reading = f'<p class="reading"><b>How I read it:</b> {escape(draft["reading"])}</p>' if "reading" in draft else ""
    return f"""<article data-code="{escape(code)}"><h3>{escape(code)}</h3>
<div class="pair"><div><h4>SFU says</h4><p>{escape(text).replace(chr(10), "<br>")}</p></div><div><h4>The app will check</h4>{_tree(say(draft["rule"]))}</div></div>{reading}
<div class="pick" role="group" aria-label="{escape(code)}"><button type="button" data-pick="ok" aria-pressed="false">Matches</button><button type="button" data-pick="bad" aria-pressed="false">Something’s wrong</button>
<input type="text" aria-label="What’s wrong with {escape(code)}" placeholder="What’s wrong?" hidden></div></article>
"""


def _tree(said) -> str:
    if isinstance(said, str):
        return f"<p>{escape(said)}</p>"
    return f"<p class='any'>{said[0]}:</p><ul>" + "".join(f"<li>{_tree(s)}</li>" for s in said[1]) + "</ul>"


PAGE = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Prerequisite review</title>
<style>
:root{color-scheme:light dark;--line:light-dark(#d9dce1,#3a3f47);--soft:light-dark(#f5f6f8,#1f2329);--ink:light-dark(#1b1f24,#e8eaed);--muted:light-dark(#59616b,#a3abb5);--ok:light-dark(#1a6b43,#6fce9e);--bad:light-dark(#a3341f,#f09a86);--note:light-dark(#fff6df,#3a3119)}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:var(--ink);background:light-dark(#fff,#15181c)}
main{max-width:960px;margin:0 auto;padding:24px 16px 120px}h1{font-size:28px;margin:0 0 8px}h2{font-size:20px;margin:40px 0 4px}h3{font-size:17px;margin:0 0 8px}h4{font-size:13px;margin:0;color:var(--muted);font-weight:600}
article{border-top:1px solid var(--line);padding:20px 0}.pair{display:grid;grid-template-columns:1fr 1fr;gap:24px}@media(max-width:640px){.pair{grid-template-columns:1fr;gap:12px}}
p{margin:4px 0}ul{margin:0;padding-left:20px}.any{font-weight:600}.reading{background:var(--note);padding:10px 12px;border-radius:6px;margin-top:12px}.muted{color:var(--muted)}
.pick{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}button,input{font:inherit;min-height:40px;border:1px solid var(--line);border-radius:6px;background:transparent;color:inherit;padding:6px 14px}button{cursor:pointer}button:focus-visible,input:focus-visible{outline:2px solid currentColor;outline-offset:2px}
[data-pick=ok][aria-pressed=true]{color:var(--ok);border-color:var(--ok);font-weight:600}[data-pick=bad][aria-pressed=true]{color:var(--bad);border-color:var(--bad);font-weight:600}.pick input{flex:1 1 240px}
.bar{position:fixed;inset:auto 0 0;background:var(--soft);border-top:1px solid var(--line);padding:12px 16px}.bar div{max-width:960px;margin:0 auto;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}.bar input{flex:1 1 200px;min-width:0}[hidden]{display:none!important}
</style></head><body><main>
<h1>Prerequisite review, {{term}}</h1>
<p>For each course, check that the right side says the same thing as the left. Look hardest at “all” and “any one”: code already checked that no course, grade or unit count is missing, but it can’t check those.</p>
<p class="muted">“Passed” means any passing grade. Your choices stay in this browser. Nothing changes in the app until you run the copied approval in Supabase.</p>
<h2>Check these first ({{flagged_count}})</h2><p class="muted">SFU’s wording was unclear, or something was left out on purpose.</p>{{flagged}}
<h2>The rest ({{plain_count}})</h2>{{plain}}
</main>
<div class="bar"><div><span id="count" role="status"></span><input id="email" type="email" aria-label="Your admin email" placeholder="Your admin email"><button type="button" id="approve">Copy approval</button><button type="button" id="problems">Copy problems</button></div></div>
<script id="data" type="application/json">{{data}}</script>
<script>
const data=JSON.parse(document.getElementById('data').textContent),KEY='review '+data.name,cards=[...document.querySelectorAll('article')]
let picks={};try{picks=JSON.parse(localStorage.getItem(KEY))||{}}catch{}
// A pick only holds for the rule it was made on.
for(const code in picks)if(!data.rules[code]||picks[code].rule!==JSON.stringify(data.rules[code]))delete picks[code]
const count=document.getElementById('count'),email=document.getElementById('email'),of=s=>Object.keys(picks).filter(c=>picks[c].pick===s)
function draw(){for(const card of cards){const p=picks[card.dataset.code],input=card.querySelector('input');for(const b of card.querySelectorAll('button'))b.setAttribute('aria-pressed',String(p?.pick===b.dataset.pick));input.hidden=p?.pick!=='bad';if(input!==document.activeElement)input.value=p?.why||''}
count.textContent=`${of('ok').length} match, ${of('bad').length} wrong, ${cards.length-Object.keys(picks).length} left`;try{localStorage.setItem(KEY,JSON.stringify(picks))}catch{}}
for(const card of cards){const code=card.dataset.code;card.addEventListener('click',e=>{const pick=e.target.dataset?.pick;if(!pick)return;if(picks[code]?.pick===pick)delete picks[code];else picks[code]={pick,why:picks[code]?.why,rule:JSON.stringify(data.rules[code])};draw()});card.querySelector('input').addEventListener('input',e=>{picks[code].why=e.target.value;draw()})}
const q=s=>"'"+s.replaceAll("'","''")+"'"
function approval(codes,who){return `-- Approves ${codes.length} prerequisite rules for ${data.name}. A rule that changed since you read it is left out.
with ok(code, rule) as (values
${codes.map(c=>`  (${q(c)}, ${q(JSON.stringify(data.rules[c]))}::jsonb)`).join(',\\n')}
), me as (select id from student.app_user where role = 'admin' and lower(email) = lower(${q(who)})
), done as (
  update catalog.course_rule r set status = 'published', reviewed_by = me.id
  from ok, me, catalog.course c
  where c.subject || ' ' || c.number = ok.code and r.course_id = c.id and r.effective_term = ${data.term} and r.status = 'draft' and r.rule = ok.rule
  returning 1)
select (select count(*) from done) as approved, ${codes.length} as sent;`}
async function copy(text,button){const was=button.dataset.name||(button.dataset.name=button.textContent);try{await navigator.clipboard.writeText(text);button.textContent='Copied'}catch{const t=document.createElement('textarea');t.value=text;document.body.append(t);t.select();button.textContent=document.execCommand('copy')?'Copied':'Couldn’t copy';t.remove()}setTimeout(()=>button.textContent=was,2000)}
document.getElementById('approve').onclick=e=>{if(!of('ok').length){count.textContent='Mark at least one course as “Matches” first';return}if(!email.value.trim()){count.textContent='Add your admin email first';email.focus();return}copy(approval(of('ok'),email.value.trim()),e.target)}
document.getElementById('problems').onclick=e=>{if(!of('bad').length){count.textContent='No problems marked';return}copy(of('bad').map(c=>c+': '+(picks[c].why||'something’s wrong')).join('\\n'),e.target)}
draw()
</script></body></html>
"""
