"""python -m programs check 2027/spring   then   review   then   load"""
import argparse
import json
import os
import sys
from pathlib import Path

from courses.shape import Unexpected, term_code

from .check import check, drafts

HAND = Path(__file__).parents[1] / "pages" / "hand.json"


def main() -> int:
    args = argparse.ArgumentParser(prog="programs", description=__doc__)
    args.add_argument("step", choices=["check", "review", "load"])
    args.add_argument("term", help="like 2027/spring")
    args.add_argument("--folder", type=Path, default=Path("out/pages"), help="where python -m pages saved its files")
    options = args.parse_args()
    try:
        term_code(options.term)
    except Unexpected as problem:
        print(f"Stopped: {problem}", file=sys.stderr)
        return 1
    folder = options.folder / options.term.replace("/", "-")
    pages = {f.stem: json.loads(f.read_text(encoding="utf-8")) for f in folder.glob("*.json")}
    found = drafts(options.term)
    missing = {d["page"] for d in found.values()} - set(pages)
    if missing or not found:
        print(f"Run python -m pages {options.term} first." if missing else f"No drafts for {options.term}.", file=sys.stderr)
        return 1
    problems = [f"{code}: {p}" for code, d in found.items() for p in check(d, pages[d["page"]]["text"])]
    if problems:
        print("\n".join(problems))
        return 1
    print(f"All {len(found)} programs account for every course and number on SFU's pages.")
    if options.step == "review":
        from .review import page

        to = options.folder.parent / f"programs-{options.term.replace('/', '-')}.html"
        to.write_text(page(options.term, found, pages), encoding="utf-8")
        print(f"Open {to} in your browser.")
    return _load(options.term, found, pages) if options.step == "load" else 0


def _load(term: str, found: dict, pages: dict) -> int:
    import psycopg

    from .load import load

    url = os.environ.get("INGEST_DATABASE_URL")
    if not url:
        print("Set INGEST_DATABASE_URL first. ingestion/courses/README.md says how.", file=sys.stderr)
        return 1
    try:
        counts, notes = load(url, term, found, pages, json.loads(HAND.read_text()))
    except psycopg.Error as error:
        # The full message can include the connection details.
        print(f"The database refused: {error.diag.message_primary or type(error).__name__}", file=sys.stderr)
        return 1
    print("\n".join(notes + [f"{counts['new']} new programs, {counts['changed']} changed, {counts['same']} already there.",
                             f"{counts['no_credit']} new no-credit rules, {counts['unread']} sentences left for a person. None are live until approved.",
                             f"{counts['no_degree_units']} courses newly marked as not counting toward a degree."]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
