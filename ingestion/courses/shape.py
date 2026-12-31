"""Turns SFU's wording into the values the catalog stores. Nothing is guessed: odd values raise."""
from __future__ import annotations  # macOS ships Python 3.9

import html
import re

SEASONS = {"spring": 1, "summer": 4, "fall": 7}
LABELS = {"writing": "W", "quantitative": "Q", "q": "Q", "humanities": "B-Hum", "social sciences": "B-Soc", "social sci": "B-Soc", "science": "B-Sci",
          "hum": "B-Hum", "soc": "B-Soc", "soc sci": "B-Soc", "sci": "B-Sci", "sciences": "B-Sci"}  # SFU isn't consistent


class Unexpected(ValueError):
    """SFU sent something this code hasn't seen before."""


def term_code(term: str) -> int:
    """'2027/spring' to 1271, SFU's own code."""
    match = re.fullmatch(r"(20\d\d)/(spring|summer|fall)", term)
    if not match:
        raise Unexpected(f"write the term like 2027/spring, not {term}")
    return (int(match[1]) - 1900) * 10 + SEASONS[match[2]]


def undergraduate(number: str) -> bool:
    """Below 500. Foundations courses are numbered X89 and X99."""
    digits = re.match(r"\d+", number)
    return not digits or int(digits[0]) < 500


def labels(designation: str) -> list[str]:
    """'Quantitative/Breadth-Social Sci/Science' to ['B-Sci', 'B-Soc', 'Q']."""
    text = designation.strip()
    if text in ("", "N/A"):
        return []
    found = set()
    for part in text.split("/"):
        name = re.sub(r"^breadth\s*-\s*", "", part.strip().lower())
        if name not in LABELS:
            raise Unexpected(f"WQB label not recognized: {designation}")
        found.add(LABELS[name])
    return sorted(found)


def components(sections: list[dict]) -> list[str]:
    """SFU's codes for how a course is taught, like ['LAB', 'LEC']."""
    return sorted({code for s in sections if (code := (s.get("sectionCode") or "").strip().upper())})


def plain(text: str | None) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text or ""))).strip()


def details(info: dict) -> dict | None:
    """Units, labels and requisite wording. None when SFU hasn't published them for this term yet."""
    units = str(info.get("units") or "").strip()
    if not units:
        return None
    if not re.fullmatch(r"\d{1,2}(\.\d)?", units):
        raise Unexpected(f"units not recognized: {units}")
    return {
        "units": float(units),
        "designations": labels(info.get("designation") or ""),
        "prerequisites": plain(info.get("prerequisites")),
        "corequisites": plain(info.get("corequisites")),
        "description": plain(info.get("description")),
    }
