"""python -m rules check 2027/spring   then   review   then   load"""
import argparse
import os
import sys
from pathlib import Path

from courses.fetch import read
from courses.shape import Unexpected, term_code

from .check import check, drafts
from .wording import wording


def main() -> int:
    args = argparse.ArgumentParser(prog="rules", description=__doc__)
    args.add_argument("step", choices=["check", "review", "load"])
    args.add_argument("term", help="like 2027/spring")
    args.add_argument("--folder", type=Path, default=Path("out/courses"), help="where python -m courses fetch saved its files")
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
    return _load(options.term, found) if options.step == "load" else _compare(options, found)


def _compare(options, found: dict) -> int:
    fetched = read(options.folder / options.term.replace("/", "-"))
    texts = {f"{c['subject']} {c['number']}": wording(c["details"]) for d in fetched.values() for c in d["courses"] if c["details"]}
    subjects = {code.split()[0] for code in found}
    problems = [f"{code}: SFU has wording, but there's no draft" for code, text in texts.items() if text and code not in found and code.split()[0] in subjects]
    for code, draft in found.items():
        problems += [f"{code}: {p}" for p in check(code, texts[code], draft)] if code in texts else [f"{code}: not fetched"]
    print("\n".join(problems) or f"All {len(found)} drafts account for everything in SFU's wording.")
    if problems:
        return 1
    if options.step == "review":
        from .review import page

        to = options.folder.parent / f"review-{options.term.replace('/', '-')}.html"
        to.write_text(page(options.term, found, texts), encoding="utf-8")
        print(f"Open {to} in your browser.")
    return 0


def _load(term: str, found: dict) -> int:
    import psycopg

    from .load import load

    url = os.environ.get("INGEST_DATABASE_URL")
    if not url:
        print("Set INGEST_DATABASE_URL first. ingestion/courses/README.md says how.", file=sys.stderr)
        return 1
    try:
        counts, notes = load(url, term, found)
    except psycopg.Error as error:
        # The full message can include the connection details.
        print(f"The database refused: {error.diag.message_primary or type(error).__name__}", file=sys.stderr)
        return 1
    print("\n".join(notes + [f"{counts['new']} new drafts, {counts['changed']} changed, {counts['same']} already there. None are live until approved."]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
