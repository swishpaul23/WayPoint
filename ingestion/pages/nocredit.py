"""Reads "may not take this course for further credit" from a subject's course list."""
from __future__ import annotations  # macOS ships Python 3.9

import re

COURSE = re.compile(r"^#+ ([A-Z]{2,4}) (X?\d{3}[A-Z]?) - ")
SENTENCE = re.compile(r"(Students (?:with|who)[^.]*?(?:further credit|cannot|may not)[^.]*)\.")
LIST = re.compile(r"(?:credit for|have taken|completed)\s+(.*?)\s*,?\s*(?:first\s+)?(?:may not|cannot)\b")
# What limits it to one topic or period. The app can't see that on a record.
LIMIT = re.compile(r"\b(?:under (?:the )?(?:title|topic|this topic)|when offered|when the subject|selected topics|offered in|between|before|in (?:spring|summer|fall))|\((?:topic|spring|summer|fall|sustainable)", re.I)


def no_credit(text: str) -> tuple[dict[str, list[dict]], list[str]]:
    """What it could read, and the sentences a person has to."""
    found: dict[str, list[dict]] = {}
    unread: list[str] = []
    code = None
    for line in text.split("\n"):
        heading = COURSE.match(line)
        if heading:
            code = f"{heading[1]} {heading[2]}"
            continue
        if not code:
            continue
        for sentence in SENTENCE.findall(line):
            if "credit" not in sentence:
                continue
            rule = _read(sentence)
            if rule:
                found.setdefault(code, []).extend({**r, "source_text": sentence + "."} for r in rule)
            else:
                unread.append(f"{code}: {sentence}.")
    return found, unread


def no_degree_units(text: str) -> list[str]:
    """Co-op work terms and the like: "Units for this course do not count towards the units required for an SFU degree"."""
    found, code = [], None
    for line in text.split("\n"):
        heading = COURSE.match(line)
        if heading:
            code = f"{heading[1]} {heading[2]}"
        elif code and re.search(r"Units (?:for|from) this course do not count towards (?:the units required for|completion of) an SFU degree", line, re.I):
            found.append(code)
    return found


def _read(sentence: str) -> list[dict] | None:
    said = LIST.search(sentence)
    if not said:
        return None
    text, only_if = said[1], None
    limit = LIMIT.search(text)
    if limit:
        text, only_if = text[: limit.start()].strip(" ,"), text[limit.start():].strip(" ()")
        if re.search(r"[A-Z]{2,4} \d{3}", only_if):
            return None  # Another course follows the condition.
    # "BUS 490-495" and "BUS 49X" are the six selected topics courses.
    text = re.sub(r"\bBUS (?:490-495|49X)\b", "BUS 490, 491, 492, 493, 494, 495", text)
    rules = []
    level = re.search(r"(?:,?\s*or\s+|^)([A-Z]{2,4}) (\d)00 or higher$", text)
    if level:
        rules.append({"blocked_by": {"subjects": [level[1]], "level_min": int(level[2]) * 100}})
        text = text[: level.start()]
    courses, subject = [], None
    for token in re.findall(r"[A-Z]{2,4} \d{3}[A-Z]?\b|\b\d{3}[A-Z]?\b|[^\s,]+", text):
        full = re.fullmatch(r"([A-Z]{2,4}) (\d{3}[A-Z]?)", token)
        if full:
            subject = full[1]
            courses.append(token)
        elif re.fullmatch(r"\d{3}[A-Z]?", token) and subject:
            courses.append(f"{subject} {token}")
        elif token not in ("or", "either"):
            return None  # Any other word means there's more to it.
    if courses:
        rules.append({"blocked_by": {"courses": courses}})
    return [{**r, **({"only_if": only_if} if only_if else {})} for r in rules] or None
