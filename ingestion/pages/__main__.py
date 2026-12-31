"""python -m pages 2027/spring"""
from __future__ import annotations  # macOS ships Python 3.9

import argparse
import hashlib
import json
import sys
from pathlib import Path

from courses.api import Api, ApiError
from courses.shape import Unexpected, term_code

from .nocredit import no_credit, no_degree_units
from .outline import outline

PAGES = json.loads((Path(__file__).parent / "pages.json").read_text())


def main() -> int:
    args = argparse.ArgumentParser(prog="pages", description="Saves the calendar pages the program rules come from.")
    args.add_argument("term", help="like 2027/spring")
    args.add_argument("--folder", type=Path, default=Path("out/pages"))
    args.add_argument("--only", nargs="+", metavar="PAGE", help="just these pages, like cmpt-major")
    options = args.parse_args()
    try:
        term_code(options.term)
        return fetch(Api(per_second=1), options.term, options.folder / options.term.replace("/", "-"), options.only)
    except (ApiError, Unexpected) as problem:
        print(f"Stopped: {problem}", file=sys.stderr)
        return 1


def fetch(api, term: str, folder: Path, only: list[str] | None = None) -> int:
    wanted = {**PAGES["programs"], **{f"courses-{s}": f"courses/{s}.html" for s in PAGES["subjects"]}}
    unknown = set(only or []) - set(wanted)
    if unknown:
        raise Unexpected(f"no page called {', '.join(sorted(unknown))}")
    folder.mkdir(parents=True, exist_ok=True)
    wanted = {name: path for name, path in wanted.items() if not only or name in only}
    missing = 0
    for name, path in wanted.items():
        url = f"https://www.sfu.ca/students/calendar/{term}/{path}"
        html = api.page(url)
        text = outline(html) if html else ""
        if len(text) < 200:
            print(f"  Check {name}: {'the page was not found' if html is None else 'almost nothing could be read'}")
            missing += 1
            continue
        page = {"url": url, "sha256": hashlib.sha256(text.encode()).hexdigest(), "text": text}
        if name.startswith("courses-"):
            page["no_credit"], page["unread"] = no_credit(text)
            page["no_degree_units"] = no_degree_units(text)
            print(f"{name}: {len(page['no_credit'])} courses with a no-credit rule, {len(page['unread'])} to read by hand, {len(page['no_degree_units'])} with no degree units")
        else:
            print(f"{name}: {len(text)} characters")
        (folder / f"{name}.json").write_text(json.dumps(page, indent=1, ensure_ascii=False), encoding="utf-8")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
