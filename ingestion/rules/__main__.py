"""python -m rules check 2027/spring   then   review   then   load"""
from __future__ import annotations  # macOS ships Python 3.9

import argparse
import json
import os
import sys
from pathlib import Path

from courses.fetch import read
from courses.shape import Unexpected, term_code

from .check import check, drafts
from .wording import calendar_wording, wording

# Every course of these with wording must have a draft. Other subjects only have the ones a program names.
COMPLETE = {"BUS", "CMPT", "PSYC", "CRIM", "ECON", "CMNS", "BPK", "BISC", "HSCI"}


def main() -> int:
    args = argparse.ArgumentParser(prog="rules", description=__doc__)
    args.add_argument("step", choices=["check", "review", "load"])
    args.add_argument("term", help="like 2027/spring")
    args.add_argument("--folder", type=Path, default=Path("out/courses"), help="where python -m courses fetch saved its files")
    args.add_argument("--pages", type=Path, default=Path("out/pages"), help="where python -m pages saved its files")
    options = args.parse_args()
    try:
        term_code(options.term)
    except Unexpected as problem:
        print(f"Stopped: {problem}", file=sys.stderr)
        return 1
    found = drafts(options.term)
    if not found:
        print(f"No drafts for {options.term}.", file=sys.stderr)
        return 1
    calendar = _calendar(options, found)
    return _load(options.term, found, calendar) if options.step == "load" else _compare(options, found, calendar)


def _calendar(options, found: dict) -> dict[str, dict]:
    """Wording and address for drafts that come from the calendar's course list."""
    said: dict[str, dict] = {}
    for subject in sorted({code.split()[0] for code, d in found.items() if d.get("from") == "calendar"}):
        file = options.pages / options.term.replace("/", "-") / f"courses-{subject.lower()}.json"
        if file.exists():
            page = json.loads(file.read_text(encoding="utf-8"))
            said.update({code: {"text": text, "url": page["url"]} for code, text in calendar_wording(page["text"]).items()})
    return said


def _compare(options, found: dict, calendar: dict) -> int:
    fetched = read(options.folder / options.term.replace("/", "-"))
    texts = {f"{c['subject']} {c['number']}": wording(c["details"]) for d in fetched.values() for c in d["courses"] if c["details"]}
    odd = [f"{code}: SFU has an outline this term, so draft from that" for code, d in found.items() if d.get("from") == "calendar" and code in texts]
    texts.update({code: calendar[code]["text"] for code, d in found.items() if d.get("from") == "calendar" and code in calendar})
    left = sorted(code for code, text in texts.items() if text and code not in found and code.split()[0] in {c.split()[0] for c in found} - COMPLETE)
    problems = odd + [f"{code}: SFU has wording, but there's no draft" for code, text in texts.items() if text and code not in found and code.split()[0] in COMPLETE]
    for code, draft in found.items():
        problems += [f"{code}: {p}" for p in check(code, texts[code], draft)] if code in texts else [f"{code}: not fetched. Run python -m {'pages' if draft.get('from') == 'calendar' else 'courses fetch'} {options.term} first"]
    print("\n".join(problems) or f"All {len(found)} drafts account for everything in SFU's wording.")
    if left:
        print(f"Not drafted, so the app says \"not checked\": {', '.join(left)}")
    if problems:
        return 1
    if options.step == "review":
        from .review import page

        to = options.folder.parent / f"review-{options.term.replace('/', '-')}.html"
        to.write_text(page(options.term, found, texts), encoding="utf-8")
        print(f"Open {to} in your browser.")
    return 0


def _load(term: str, found: dict, calendar: dict) -> int:
    import psycopg

    from .load import load

    url = os.environ.get("INGEST_DATABASE_URL")
    if not url:
        print("Set INGEST_DATABASE_URL first. ingestion/courses/README.md says how.", file=sys.stderr)
        return 1
    try:
        counts, notes = load(url, term, found, calendar)
    except psycopg.Error as error:
        # The full message can include the connection details.
        print(f"The database refused: {error.diag.message_primary or type(error).__name__}", file=sys.stderr)
        return 1
    print("\n".join(notes + [f"{counts['new']} new drafts, {counts['changed']} changed, {counts['same']} already there. None are live until approved."]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
