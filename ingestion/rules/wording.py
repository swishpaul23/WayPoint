"""What SFU's requisite wording mentions, read without trying to understand it."""
from __future__ import annotations  # macOS ships Python 3.9

import hashlib
import re

COURSE = re.compile(r"\b(?:([A-Z]{2,4}) )?(X?\d{3}W?)\b(?!\.\d)")
SEASON = {"spring": "1", "summer": "4", "fall": "7"}


def wording(details: dict) -> str:
    """Both of SFU's fields as one text, since either can hold a co-requisite."""
    before, along = details["prerequisites"], details["corequisites"]
    return "\n".join([before] * bool(before) + [f"Corequisite: {along}"] * bool(along))


def fingerprint(text: str) -> str:
    """Kept beside each draft, so a rule can't outlive the wording it was made from."""
    return hashlib.sha256(text.encode()).hexdigest()


def courses(text: str) -> set[str]:
    """'BUS 343, 336, 360W' names three BUS courses."""
    found, subject = set(), None
    for match in COURSE.finditer(text):
        subject = match[1] or subject
        if subject:
            found.add(f"{subject} {match[2]}")
    return found


def grades(text: str) -> set[str]:
    return set(re.findall(r"\b([A-D][+-])", text))


def units(text: str) -> set[int]:
    return {int(n) for n in re.findall(r"\b(\d{1,3}) units", text)}


def gpas(text: str) -> set[float]:
    return {float(n) for n in re.findall(r"\b(\d\.\d{1,2})\b", text)}


def admission_terms(text: str) -> set[str]:
    return {f"{year}-{SEASON[season.lower()]}" for season, year in re.findall(r"\b(Spring|Summer|Fall) (20\d\d)", text)}
