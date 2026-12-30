"""Step 2: read courses from an already redacted transcript. Plain code, no AI model.

Everything read is checked against the totals printed on the transcript. Problems are
listed as codes in `issues`, so the student knows what to check before confirming.
"""
from __future__ import annotations  # macOS ships Python 3.9

import re
from datetime import datetime

import pymupdf

from .errors import TranscriptError
from .layout import Word, rows_of, text_of, words_on
from .redact import Redacted

SEASON = {"Spring": "1", "Summer": "4", "Fall": "7"}  # same term ids as src/engine/terms.ts
POINTS = {"A+": 4.33, "A": 4, "A-": 3.67, "B+": 3.33, "B": 3, "B-": 2.67,
          "C+": 2.33, "C": 2, "C-": 1.67, "D": 1, "F": 0}  # same as src/engine/grades.ts
COLUMNS = ["code", "title", "repeat", "attempted", "completed", "grade", "points", "average", "size"]
COURSE = re.compile(r"^[A-Z]{2,5} \d{3}[A-Z]?$")
TERM = re.compile(r"^(\d{4}) (Spring|Summer|Fall)$")
NUMBER = r"(-?\d+\.\d+)"
TOTALS = re.compile(rf"^(Term|Cumulative) Totals: {NUMBER} {NUMBER} {NUMBER}$")
GPAS = re.compile(rf"^Term GPA: {NUMBER} Cumulative GPA: {NUMBER}$")
TRANSFER = re.compile(rf"Total Units: {NUMBER}$")
TESTS = re.compile(rf"Test Transfer Totals: {NUMBER} {NUMBER} {NUMBER}$")
ISSUED = re.compile(r"Date of Issue: ([A-Z][a-z]+ \d{1,2}),? (\d{4})")
EXPECTED = re.compile(
    r"^(Student Name:|ID Number:|Birthdate:|Date of Issue:|Page \d+ of \d+$|Unofficial Transcript$|Credentials Awarded$"
    r"|Beginning of |End of |- - - End of |Transfer Credits$|Test Credits|Units Attempted Units Completed"
    r"|Attempted Completed Points|Academic Standing:)")


def parse(redacted: Redacted) -> dict:
    if not isinstance(redacted, Redacted):
        raise TypeError("parse() only accepts the result of redact()")
    record = {"source": "transcript", "issued": None, "first_term": None, "program": None,
              "transfer_units": 0.0, "test_units": 0.0, "terms": [], "attempts": [], "issues": []}
    term = None
    columns: list[float] = []
    in_program = False
    with pymupdf.open(stream=redacted.pdf, filetype="pdf") as doc:
        for number, page in enumerate(doc, 1):
            for row in rows_of(words_on(page)):
                text = text_of(row)
                if issued := ISSUED.search(text):
                    record["issued"] = datetime.strptime(" ".join(issued.groups()), "%B %d %Y").date().isoformat()
                if match := TERM.match(text):
                    term = {"term": f"{match[1]}-{SEASON[match[2]]}", "program": ""}
                    record["terms"].append(term)
                    in_program = True
                elif text.startswith("Course Description "):
                    columns = [w.x0 for w in row]
                    in_program = False
                elif EXPECTED.match(text):
                    continue
                elif in_program:
                    term["program"] = f"{term['program']} {text}".strip()
                elif match := TOTALS.match(text):
                    term["total" if match[1] == "Term" else "cumulative"] = [float(n) for n in match.groups()[1:]]
                elif match := GPAS.match(text):
                    term["term_gpa"], term["cumulative_gpa"] = map(float, match.groups())
                elif match := TESTS.search(text):
                    record["test_units"] += float(match[2])
                elif match := TRANSFER.search(text):
                    record["transfer_units"] += float(match[1])
                elif course := _course(row, columns, term):
                    record["attempts"].append(course)
                else:
                    record["issues"].append({"code": "unread_line", "page": number})
    if not record["attempts"]:
        raise TranscriptError("not_recognized")
    record["issues"] += _check(record)
    record["first_term"] = record["terms"][0]["term"]
    record["program"] = record["terms"][-1]["program"]
    for a in record["attempts"]:
        del a["points"]
    return record


def _course(row: list[Word], columns: list[float], term: dict | None) -> dict | None:
    if term is None or len(columns) != len(COLUMNS):
        return None
    cells = dict.fromkeys(COLUMNS, "")
    for w in row:
        at = max((i for i, x in enumerate(columns) if (w.x0 + w.x1) / 2 >= x - 4), default=0)
        cells[COLUMNS[at]] = f"{cells[COLUMNS[at]]} {w.text}".strip()
    try:
        attempted, completed, points = (float(cells[c]) for c in ("attempted", "completed", "points"))
    except ValueError:
        return None
    if not COURSE.match(cells["code"]):
        return None
    grade = cells["grade"] or None
    return {"code": cells["code"], "title": cells["title"], "term": term["term"],
            "state": "completed" if grade else "enrolled",
            "credits": completed if grade else attempted, "units_attempted": attempted,
            "grade": grade, "repeat_code": cells["repeat"] or None, "points": points}


def _check(record: dict) -> list[dict]:
    issues = []
    earned = record["transfer_units"] + record["test_units"]
    points = graded_units = 0.0
    for term in record["terms"]:
        at = {"term": term["term"]}
        rows = [a for a in record["attempts"] if a["term"] == term["term"]]
        if not {"term_gpa", "cumulative"} <= term.keys() or not isinstance(term.get("total"), list):
            issues.append({"code": "totals_missing", **at})
            continue
        for a in rows:
            if a["grade"] in POINTS and a["units_attempted"]:
                if not _close(POINTS[a["grade"]] * a["units_attempted"], a["points"], 0.011):
                    issues.append({"code": "grade_points_mismatch", **at, "course": a["code"]})
            elif a["grade"] and a["grade"] != "P" and a["grade"] not in POINTS:
                issues.append({"code": "check_grade", **at, "course": a["code"]})
        done = sum(a["credits"] for a in rows if a["state"] == "completed")
        term_points = sum(a["points"] for a in rows)
        term_graded = sum(a["units_attempted"] for a in rows if a["grade"] in POINTS)
        earned, points, graded_units = earned + done, points + term_points, graded_units + term_graded
        attempted = sum(a["units_attempted"] for a in rows)
        if not all(map(_close, (attempted, done, term_points), term["total"])):
            issues.append({"code": "term_units_mismatch", **at})
        if not (_close(earned, term["cumulative"][1]) and _close(points, term["cumulative"][2])):
            issues.append({"code": "cumulative_mismatch", **at})
        if not (_close(_gpa(term_points, term_graded), term["term_gpa"])
                and _close(_gpa(points, graded_units), term["cumulative_gpa"])):
            issues.append({"code": "gpa_mismatch", **at})
    return issues


def _gpa(points: float, units: float) -> float:
    return points / units if units else 0.0


def _close(a: float, b: float, tolerance: float = 0.0051) -> bool:
    return abs(a - b) <= tolerance
