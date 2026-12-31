"""What SFU's requisite wording mentions, read without trying to understand it."""
from __future__ import annotations  # macOS ships Python 3.9

import hashlib
import re

COURSE = re.compile(r"\b(?:([A-Z]{2,4}) )?(X?\d{3}W?)\b(?!\.\d|-(?:level|division))")
SEASON = {"spring": "1", "summer": "4", "fall": "7"}


def wording(details: dict) -> str:
    """Both of SFU's fields as one text, since either can hold a co-requisite."""
    before, along = details["prerequisites"], details["corequisites"]
    return "\n".join([before] * bool(before) + [f"Corequisite: {along}"] * bool(along))


HEADING = re.compile(r"^#+ ([A-Z]{2,4} X?\d{3}[A-Z]?) - ")
# What follows the requisites in a course's calendar entry.
AFTER = re.compile(r"\s*(?:Students (?:with|who have (?:taken|completed|obtained))\b.*?credit|Students cannot obtain credit|(?:Writing|Quantitative|Breadth)\b[^.]*\.\s*$|This course (?:may|is)\b)", re.S)


def calendar_wording(text: str) -> dict[str, str]:
    """Requisites from a subject's calendar page, for courses with no outline this term."""
    found: dict[str, str] = {}
    code = None
    for line in text.split("\n"):
        heading = HEADING.match(line)
        if heading:
            code = heading[1]
        elif code and code not in found:
            start = re.search(r"\b(?:Prerequisite|Corequisite)s?: ?", line)
            if start:
                said = line[start.start() if start[0].startswith("Co") else start.end():]
                end = AFTER.search(said)
                found[code] = (said[: end.start()] if end else said).strip()
    return found


def fingerprint(text: str) -> str:
    """Kept beside each draft, so a rule can't outlive the wording it was made from."""
    return hashlib.sha256(text.encode()).hexdigest()


def courses(text: str) -> set[str]:
    """'BUS 343, 336, 360W' names three BUS courses."""
    found, subject = set(), None
    # "BUS (or BUEC) 232" is two names for one number.
    text = re.sub(r"\b([A-Z]{2,4}) \(or ([A-Z]{2,4})\) (\d{3})", r"\1 \3 or \2 \3", text)
    for match in COURSE.finditer(text):
        subject = match[1] or subject
        if subject:
            found.add(f"{subject} {match[2]}")
    return found


def grades(text: str) -> set[str]:
    """With a sign anywhere, or a plain letter after "grade of"."""
    return set(re.findall(r"\b([A-D][+-])", text)) | set(re.findall(r"\bgrade of (?:at least )?([A-D][+-]?)(?![\w+-])", text))


def units(text: str) -> set[int]:
    found = re.findall(r"\b(\d{1,3}|three|six|nine) (?:upper division )?(?:[A-Z]{4} )?(?:units|credits)", text, re.I)
    return {{"three": 3, "six": 6, "nine": 9}.get(n.lower()) or int(n) for n in found}


def gpas(text: str) -> set[float]:
    return {float(n) for n in re.findall(r"\b(\d\.\d{1,2})\b", text)}


def admission_terms(text: str) -> set[str]:
    return {f"{year}-{SEASON[season.lower()]}" for season, year in re.findall(r"\b(Spring|Summer|Fall) (20\d\d)", text)}
