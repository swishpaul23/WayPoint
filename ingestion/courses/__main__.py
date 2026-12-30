"""python -m courses fetch 2027/spring   then   python -m courses load 2027/spring"""
import argparse
import os
import sys
from pathlib import Path

from .api import Api, ApiError
from .fetch import fetch, read
from .shape import Unexpected, term_code


def main() -> int:
    args = argparse.ArgumentParser(prog="courses", description=__doc__)
    args.add_argument("step", choices=["fetch", "load"])
    args.add_argument("terms", nargs="+", metavar="term", help="like 2027/spring")
    args.add_argument("--only", nargs="+", type=str.lower, metavar="DEPT", help="fetch only these, like BUS CMPT")
    args.add_argument("--offered-only", action="store_true", help="just which courses ran, for older terms. Much faster")
    args.add_argument("--past", action="store_true", help="for finished terms: units and WQB labels, without counting sections. About 5 minutes a term")
    args.add_argument("--folder", type=Path, default=Path("out/courses"))
    options = args.parse_args()
    try:
        for term in options.terms:
            term_code(term)
        return (_fetch if options.step == "fetch" else _load)(options)
    except (ApiError, Unexpected) as problem:
        print(f"Stopped: {problem}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nStopped. Run it again to carry on from here.", file=sys.stderr)
        return 1


def _fetch(options) -> int:
    api = Api()
    for term in options.terms:
        print(term)
        courses = [c for d in read(fetch(api, term, options.folder, options.only, options.offered_only, options.past)).values() for c in d["courses"]]
        unpublished = sum(not c["details"] and "problem" not in c for c in courses)
        print(f"{len(courses)} courses." + (f" {unpublished} without units or prerequisites yet." if unpublished and not options.offered_only else ""))
        _problems(courses)
    return 0


def _load(options) -> int:
    import psycopg

    from .load import Refused, load

    url = os.environ.get("INGEST_DATABASE_URL")
    if not url:
        print("Set INGEST_DATABASE_URL first. ingestion/courses/README.md says how.", file=sys.stderr)
        return 1
    # Oldest first, though the result is the same either way.
    for term in sorted(options.terms, key=term_code):
        departments = read(options.folder / term.replace("/", "-"))
        if not departments:
            print(f"Nothing fetched for {term} yet.", file=sys.stderr)
            return 1
        try:
            counts = load(url, departments)
        except Refused as problem:
            print(f"Stopped: {problem}", file=sys.stderr)
            return 1
        except psycopg.Error as error:
            # The full message can include the connection details.
            print(f"The database refused: {error.diag.message_primary or type(error).__name__}", file=sys.stderr)
            return 1
        print(f"{term}: {counts['offered']} courses offered, {counts['dropped']} no longer listed, {counts['waiting']} waiting for units")
        _problems([c for d in departments.values() for c in d["courses"]])
    return 0


def _problems(courses: list[dict]) -> None:
    for c in courses:
        if "problem" in c:
            print(f"  Check {c['subject']} {c['number']}: {c['problem']}")


if __name__ == "__main__":
    sys.exit(main())
