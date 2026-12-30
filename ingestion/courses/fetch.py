"""Saves one term's undergraduate courses to a file, a department at a time, so a stopped run can go on."""
from __future__ import annotations  # macOS ships Python 3.9

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .api import Api, ApiError
from .shape import Unexpected, details, term_code, undergraduate

WORKERS = 3


def fetch(api: Api, term: str, folder: Path, only: list[str] | None = None, offered_only: bool = False, say=print) -> Path:
    term_code(term)
    parts = folder / term.replace("/", "-")
    parts.mkdir(parents=True, exist_ok=True)
    listed = api.get(*term.split("/"))
    if not listed:
        raise ApiError(f"SFU has no courses for {term}")
    departments = [d["value"] for d in listed]
    unknown = set(only or []) - set(departments)
    if unknown:
        raise ApiError(f"not offered in {term}: {', '.join(sorted(unknown))}")

    for department in only or departments:
        saved = parts / f"{department}.json"
        if saved.exists() and _covers(saved, offered_only):
            continue
        result = _department(api, term, department, offered_only)
        _write(saved, result)
        say(f"{department.upper()}: {len(result['courses'])} courses")
    return parts


def _department(api: Api, term: str, department: str, offered_only: bool) -> dict:
    numbers = [n for n in api.get(*term.split("/"), department) or [] if undergraduate(n["value"])]
    read = (lambda n: _listed(department, n)) if offered_only else (lambda n: course_in(api, term, department, n))
    with ThreadPoolExecutor(WORKERS) as pool:
        courses = [c for c in pool.map(read, numbers) if c]
    return {"term": term, "offered_only": offered_only, "courses": courses}


def _listed(department: str, number: dict) -> dict:
    return {"subject": department.upper(), "number": number["text"].upper(), "title": number.get("title") or "", "sections": None, "details": None}


def course_in(api: Api, term: str, department: str, number: dict) -> dict | None:
    """Keeps course facts only. Instructor names and contact details in the outline are left behind."""
    path = (*term.split("/"), department, number["value"])
    sections = api.get(*path)
    # SFU lists a few courses that have no sections. Those aren't being taught.
    if not sections:
        return None
    course = _listed(department, number)
    main = [s for s in sections if s.get("classType") == "e"] or sections
    course["sections"] = len(main)
    # Some sections have no outline, so try the next one.
    for section in main:
        outline = api.get(*path, section["value"])
        if not outline or not outline.get("info"):
            continue
        try:
            course["details"] = details(outline["info"])
        except Unexpected as problem:
            course["problem"] = str(problem)
            break
        if course["details"]:
            break
    return course


def _covers(saved: Path, offered_only: bool) -> bool:
    return offered_only or not json.loads(saved.read_text())["offered_only"]


def _write(path: Path, data: dict) -> None:
    """In one move, so a stopped run never leaves half a file."""
    half = path.with_suffix(".part")
    half.write_text(json.dumps(data, indent=1))
    half.replace(path)


def read(parts: Path) -> dict[str, dict]:
    return {p.stem: json.loads(p.read_text()) for p in sorted(parts.glob("*.json"))}
