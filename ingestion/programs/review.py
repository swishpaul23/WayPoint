"""One page to read the program drafts beside SFU's wording. Unclear ones are marked."""
from __future__ import annotations  # macOS ships Python 3.9

from html import escape

from pages.outline import sections
from rules.review import PAGE, _tree
from rules.say import say

from .check import places

STYLE = PAGE[PAGE.index("<style>") : PAGE.index("</style>") + 8]


def page(term: str, found: dict[str, dict], pages: dict[str, dict]) -> str:
    unclear = [(d, r) for d in found.values() for r in d["requirements"] if "reading" in r]
    body = [f"<h1>Program review, {escape(term)}</h1><p>What the app will check, beside SFU’s own words. Code has checked that no course or number is missing. It can’t check “all” and “any one”.</p>",
            f"<h2>Judgment calls ({len(unclear)})</h2><ul>"]
    body += [f'<li><a href="#{d["code"]}-{r["key"]}">{escape(d["name"])}: {escape(r["label"])}</a><br>{escape(r["reading"])}</li>' for d, r in unclear]
    body.append("</ul>")
    for d in found.values():
        text = sections(pages[d["page"]]["text"])
        body.append(f'<h2>{escape(d["name"])}</h2><p class="muted"><a href="{escape(pages[d["page"]]["url"])}">SFU’s page</a></p>')
        shown = None
        for r in d["requirements"]:
            if r["rule"] is None:
                body.append(f"<h3>{escape(r['label'])}</h3>")
                continue
            says = "<p class='muted'>Same section as above.</p>" if shown == places(r) else "".join(
                f"<details{' open' if len(text[s]) < 500 else ''}><summary>{escape(s.split(' > ')[-1])}</summary><p>{escape(text[s]).replace(chr(10), '<br>')}</p></details>" for s in places(r))
            shown = places(r)
            reading = f'<p class="reading"><b>How I read it:</b> {escape(r["reading"])}</p>' if "reading" in r else ""
            body.append(f'<article id="{d["code"]}-{r["key"]}"><h3>{escape(r["label"])}</h3><div class="pair"><div><h4>SFU says</h4>{says}</div><div><h4>The app will check</h4>{_tree(say(r["rule"]))}</div></div>{reading}</article>')
        left = "".join(f"<li>{escape(k if k != '*' else 'Everything else')}: {escape(v)}</li>" for k, v in d["skipped"].items())
        body.append(f"<details><summary>Left out on purpose ({len(d['skipped'])})</summary><ul>{left}</ul></details>" if left else "")
    return f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Program review</title>{STYLE}</head><body><main>{"".join(body)}</main></body></html>'
