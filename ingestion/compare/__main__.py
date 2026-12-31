"""python -m compare transcript.pdf progress-report.pdf

Checks your own transcript against the program rules, to compare with SFU's Academic Progress Report.
The report is optional, and only read for which courses your test and transfer credit stands for.
Everything stays in out/compare on this computer. SFU's public course list is asked for each course's labels.
Prints counts only: no names, courses or grades.
"""
from __future__ import annotations  # macOS ships Python 3.9

import argparse
import json
import subprocess
import sys
from pathlib import Path

from courses.api import Api
from transcript.__main__ import write_private
from transcript.errors import TranscriptError
from transcript.parse import parse
from transcript.progress import elsewhere
from transcript.redact import redact

from .labels import add_labels

INGESTION = Path(__file__).parents[1]
RULES = "2027-spring"
DEFAULT = ["sfu-major", "bus-major", "bus-finance"]


def main() -> int:
    known = sorted(f.stem for f in (INGESTION / "programs" / "drafts" / RULES).glob("*.json"))
    args = argparse.ArgumentParser(prog="compare", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("transcript", type=Path, help="your unofficial transcript PDF from goSFU")
    args.add_argument("report", type=Path, nargs="?", help="your Academic Progress Report PDF")
    args.add_argument("--programs", nargs="+", choices=known, default=DEFAULT, metavar="PROGRAM", help="any of: " + ", ".join(known))
    options = args.parse_args()

    out = INGESTION / "out"
    pages = [json.loads(f.read_text(encoding="utf-8")) for f in sorted((out / "pages" / RULES).glob("courses-*.json"))]
    if not pages:
        print("Run python -m pages 2027/spring first.", file=sys.stderr)
        return 1
    reading = "transcript"
    try:
        record = parse(redact(options.transcript.expanduser().read_bytes()))
        reading = "Progress Report"
        transferred = elsewhere(options.report.expanduser().read_bytes()) if options.report else []
    except OSError:
        print("That file couldn't be opened. Check the name, and drag the file into the Terminal to paste its full path.", file=sys.stderr)
        return 1
    except TranscriptError as error:
        hint = " Give the unofficial transcript first, then the Academic Progress Report." if error.code == "not_recognized" else ""
        print(f"Could not read this {reading}: {error.code}.{hint}", file=sys.stderr)
        return 1

    folder = out / "compare"
    folder.mkdir(parents=True, exist_ok=True)
    if options.report:
        print(f"Found {len(transferred)} test and transfer courses in your Progress Report.")
    print(f"Read {len(record['attempts'])} courses. Looking up their labels, which takes about a second each the first time.")
    cache = folder / "labels.json"
    labels = json.loads(cache.read_text()) if cache.exists() else {}
    unsure = add_labels(Api(), record["attempts"], labels)
    write_private(cache, json.dumps(labels).encode())
    write_private(folder / "record.json", json.dumps({
        "transcript": record, "transferred": transferred, "unlabelled": unsure, "programs": options.programs, "rules": RULES, "no_credit": _no_credit(pages),
        "no_degree_units": [c for p in pages for c in p["no_degree_units"]]}).encode())

    try:
        done = subprocess.run(["node", "tools/run-compare.mjs"], cwd=INGESTION.parent)
    except FileNotFoundError:
        print("Node isn't installed, or this Terminal can't find it.", file=sys.stderr)
        return 1
    if done.returncode:
        return 1
    if unsure:
        print(f"{len(unsure)} courses have labels SFU's list doesn't show. The page names them.")
    page = folder / "report.html"
    print(f"Open {page} in your browser. It has your grades in it, so don't share it.")
    return 0


def _no_credit(pages: list[dict]) -> dict[str, list[dict]]:
    """The same rules python -m programs load saves."""
    hand = json.loads((INGESTION / "pages" / "hand.json").read_text())
    rules = {course: [{k: r[k] for k in ("blocked_by", "only_if") if r.get(k)} for r in found] for p in pages for course, found in p["no_credit"].items()}
    for line in (line for p in pages for line in p["unread"]):
        course = line.split(": ", 1)[0]
        for blocker in hand.get(course, []):
            rules.setdefault(course, []).append({"blocked_by": blocker})
    return rules


if __name__ == "__main__":
    sys.exit(main())
