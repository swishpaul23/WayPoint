"""Each course's writing, quantitative and breadth labels in the term it was taken. SFU changes them, so today's won't do."""
from __future__ import annotations  # macOS ships Python 3.9

from courses.api import ApiError
from courses.fetch import course_in
from courses.shape import Unexpected

SEASONS = {"1": "spring", "4": "summer", "7": "fall"}


def add_labels(api, attempts: list[dict], known: dict[str, list[str]]) -> list[str]:
    """Fills in `designations`, using and adding to `known`. Returns the courses SFU's API couldn't settle."""
    unsure = []
    for a in attempts:
        key = f"{a['term']} {a['code']}"
        if key not in known:
            found = _look_up(api, a)
            if found is not None:
                known[key] = found
        a["designations"] = known.get(key, [])
        if key not in known:
            unsure.append(a["code"])
    return unsure


def _look_up(api, a: dict) -> list[str] | None:
    year, season = a["term"].split("-")
    department, number = a["code"].split()
    try:
        course = course_in(api, f"{year}/{SEASONS[season]}", department.lower(), {"value": number.lower(), "text": number}, past=True)
    except (ApiError, Unexpected):
        return None
    return course["details"]["designations"] if course and course["details"] else None
