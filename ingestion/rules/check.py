"""Compares each draft with SFU's wording. It can't tell whether AND and OR are right: that's for the reviewer."""
from __future__ import annotations  # macOS ships Python 3.9

import json
import re
from pathlib import Path

from . import wording as said

HERE = Path(__file__).parent
# Said once on the program page, not in each course: "a grade of C- or better in prerequisite courses".
HOUSE_GRADE = {"BPK": "C-"}
PROGRAMS = json.loads((HERE / "programs.json").read_text())
# Words that must leave a trace in the rule, or be explained to the reviewer.
AUDIENCES = ["actuarial", "data science", "minor", "joint", "honours", "second degree", "double degree", "certificate", "physics", "co-op"]


def drafts(term: str) -> dict[str, dict]:
    found: dict[str, dict] = {}
    for file in sorted((HERE / "drafts" / term.replace("/", "-")).glob("*.json")):
        found.update(json.loads(file.read_text()))
    return found


def nodes(rule: dict):
    yield rule
    for child in rule.get("of", []):
        yield from nodes(child)


def check(code: str, text: str, draft: dict) -> list[str]:
    """What is in one but not the other. Empty means every fact is accounted for."""
    if said.fingerprint(text) != draft["wording"]:
        return ["SFU changed the wording since this was drafted"]
    every = list(nodes(draft["rule"]))
    prose = " ".join([n.get("text", "") + " " + n.get("reason", "") for n in every])
    explained = prose + " " + draft.get("reading", "")
    problems = []

    # Facts the app can't check still have to be told to the student or the reviewer.
    told = {"course": said.courses(prose), "units": said.units(prose), "gpa": said.gpas(prose), "grade": said.grades(prose), "term": said.admission_terms(explained)}

    def compare(what, in_text, in_rule):
        for missing in sorted(in_text - in_rule - told.get(what, set())):
            problems.append(f"{missing} is in the wording, not in the rule")
        for extra in sorted(in_rule - in_text):
            problems.append(f"{extra} is in the rule, not in the wording")

    # Some wordings mention their own course.
    # SFU still writes PSYC 201 for what is now PSYC 201W. A rule can take either.
    named_here, ruled = said.courses(text) - {code}, {n["course"] for n in every if n["type"] == "course"}
    compare("course", named_here, {c for c in ruled if not (c.endswith("W") and c not in named_here and c[:-1] in named_here & ruled)} - set(draft.get("stands_in", [])))
    house = HOUSE_GRADE.get(code.split()[0])
    compare("grade", said.grades(text), {n["min_grade"] for n in every if "min_grade" in n} - ({house} - said.grades(text)))
    compare("units", said.units(text), {n[k] for n in every if n["type"] == "units" for k in ("min", "max") if k in n} | {n["min_units"] for n in every if n["type"] == "courses_from" and "min_units" in n})
    compare("gpa", said.gpas(text), {n["min"] for n in every if n["type"] == "gpa"})
    # "Before Fall 2023" is stored as the last term that counts, Summer 2023.
    named = said.admission_terms(text)
    ends = {n["admitted_to"] for n in every if "admitted_to" in n}
    starts = {n["admitted_from"] for n in every if "admitted_from" in n}
    compare("term", named, starts | {t if t in named else _after(t) for t in ends})

    lower = text.lower()
    together = any(n.get("concurrent") for n in every)
    # "May be taken concurrently" can also be advice about a course that isn't required.
    if together != bool(re.search(r"corequisite[^.]*\d{3}|\d{3}[^.]*corequisite", lower)) and not (together and "concurrently" in lower):
        problems.append("a co-requisite is in only one of them")
    if "recommend" in lower and not any(n["type"] == "note" for n in every):
        problems.append("a recommendation is missing")
    if ("permission" in lower or "proposal" in lower) and not any(n["type"] == "manual" for n in every):
        problems.append("permission or a proposal is missing")
    known = (explained + " " + " ".join(n["name"] for n in every if n["type"] == "program")).lower()
    problems += [f"“{word}” is in the wording, not in the rule" for word in AUDIENCES if word in lower and word not in known]
    problems += [f"{p} is not in programs.json" for n in every for p in n.get("programs", []) if p not in PROGRAMS]
    return problems


def _after(term: str) -> str:
    year, season = term.split("-")
    return {"1": f"{year}-4", "4": f"{year}-7", "7": f"{int(year) + 1}-1"}[season]
