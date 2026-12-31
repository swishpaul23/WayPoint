"""Saves one term's undergraduate courses to a file, a department at a time, so a stopped run can go on."""
from __future__ import annotations  # macOS ships Python 3.9

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .api import Api, ApiError
from .shape import Unexpected, components, details, term_code, undergraduate

WORKERS = 3


def fetch(api: Api, term: str, folder: Path, only: list[str] | None = None, offered_only: bool = False, past: bool = False, say=print) -> Path:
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
        if saved.exists() and _covers(saved, offered_only, past):
            continue
        result = _department(api, term, department, offered_only, past)
        _write(saved, result)
        say(f"{department.upper()}: {len(result['courses'])} courses")
    return parts


def _department(api: Api, term: str, department: str, offered_only: bool, past: bool) -> dict:
    numbers = [n for n in api.get(*term.split("/"), department) or [] if undergraduate(n["value"])]
    read = (lambda n: _listed(department, n)) if offered_only else (lambda n: course_in(api, term, department, n, past))
    with ThreadPoolExecutor(WORKERS) as pool:
        courses = [c for c in pool.map(read, numbers) if c]
    return {"term": term, "offered_only": offered_only, "courses": courses}


def _listed(department: str, number: dict) -> dict:
    return {"subject": department.upper(), "number": number["text"].upper(), "title": number.get("title") or "", "sections": None, "components": None, "details": None}


def course_in(api: Api, term: str, department: str, number: dict, past: bool = False) -> dict | None:
    """Keeps course facts only. Instructor names and contact details in the outline are left behind.

    `past` skips the list of sections, so it can't say how many there were or whether the course had
    tutorials or labs. Nearly every course has a section D100, so asking for it first saves half the requests.
    """
    path = (*term.split("/"), department, number["value"])
    if past:
        course = _listed(department, number)
        _read(course, api.get(*path, "d100"))
        if course["details"] or "problem" in course:
            return course
    sections = api.get(*path)
    # SFU lists a few courses that have no sections. Those aren't being taught.
    if not sections:
        return None
    course = _listed(department, number)
    main = [s for s in sections if s.get("classType") == "e"] or sections
    course["sections"] = len(main)
    course["components"] = components(sections) or None
    # Some sections have no outline, so try the next one.
    for section in main:
        _read(course, api.get(*path, section["value"]))
        if course["details"] or "problem" in course:
            break
    return course


def _read(course: dict, outline) -> None:
    if not outline or not outline.get("info"):
        return
    try:
        course["details"] = details(outline["info"])
    except Unexpected as problem:
        course["problem"] = str(problem)


def _covers(saved: Path, offered_only: bool, past: bool) -> bool:
    """Departments with wording this code couldn't read are fetched again, in case it can now. So are
    ones saved before descriptions and components were kept."""
    data = json.loads(saved.read_text())
    if offered_only:
        return not any("problem" in c for c in data["courses"])
    return not data["offered_only"] and all(
        "problem" not in c and "description" in (c["details"] or {"description": ""}) and (past or ("components" in c and c["sections"] is not None))
        for c in data["courses"])


def _write(path: Path, data: dict) -> None:
    """In one move, so a stopped run never leaves half a file."""
    half = path.with_suffix(".part")
    half.write_text(json.dumps(data, indent=1))
    half.replace(path)


def read(parts: Path) -> dict[str, dict]:
    return {p.stem: json.loads(p.read_text()) for p in sorted(parts.glob("*.json"))}
