"""Test and transfer courses from an Academic Progress Report. The transcript only gives their total units.

Keeps those course rows and nothing else, so the name, student number and everything else in the report are never saved.
"""
from __future__ import annotations  # macOS ships Python 3.9

import re
from collections import Counter

import pymupdf

from .errors import TranscriptError
from .layout import rows_of, text_of, words_on

TABLE = re.compile(r"^Course Course Title\b")
ROW = re.compile(
    r"^(?P<subject>[A-Z]{2,5}) (?P<number>\d[\dX]{2}[A-Z]?) (?P<title>.*?) (?P<units>\d{1,2}\.\d\d)(?: (?P<wqb>[WQB][\w/-]*))?"
    r" (?P<year>20\d\d) (?P<season>SP|SU|FA)\b ?(?P<rest>.*)$")
SEASON = {"SP": 1, "SU": 4, "FA": 7}  # same term ids as src/engine/terms.ts
MAX_PAGES = 60
LABELS = {"W": "W", "Q": "Q", "HUM": "B-Hum", "SOC": "B-Soc", "SCI": "B-Sci"}


def elsewhere(pdf: bytes) -> list[dict]:
    """Every course with test or transfer credit, once each."""
    try:
        doc = pymupdf.open(stream=pdf, filetype="pdf")
    except Exception as error:  # PyMuPDF raises its own mix of types
        raise TranscriptError("not_a_pdf") from error
    most: Counter = Counter()
    here: Counter = Counter()
    seen = False
    with doc:
        if doc.needs_pass:
            raise TranscriptError("password_required")
        if len(doc) > MAX_PAGES:
            raise TranscriptError("too_large")
        for page in doc:
            for row in rows_of(words_on(page)):
                text = text_of(row)
                if TABLE.match(text):
                    most |= here
                    here = Counter()
                elif match := ROW.match(text):
                    seen = True
                    course = _course(match)
                    if course:
                        here[course] += 1
    # A course is listed under every requirement it meets. Two alike in one table really are two.
    most |= here
    if not seen:
        raise TranscriptError("not_recognized")
    found = []
    for (code, title, units, labels, term, grade), times in most.items():
        for n in range(times):
            found.append({"code": code if n == 0 else f"{code} ({n + 1})", "title": title, "units": units, "designations": list(labels), "term": term, "grade": grade})
    return found


def _course(match: re.Match) -> tuple | None:
    grade, _, status = match["rest"].partition(" ")
    if status not in ("Test Credit", "Transferred"):
        return None
    labels = {LABELS.get(part.upper().replace("B-", "")) for part in (match["wqb"] or "").split("/")} - {None}
    return (f"{match['subject']} {match['number']}", match["title"], float(match["units"]), tuple(sorted(labels)),
            f"{match['year']}-{SEASON[match['season']]}", "TR" if status == "Test Credit" else grade)
