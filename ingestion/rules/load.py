"""Puts checked drafts in the database. It can't approve anything, and it leaves approved rules alone."""
from __future__ import annotations  # macOS ships Python 3.9

import json
from collections import Counter

import psycopg

from courses.shape import term_code

from .check import check
from .wording import wording

SOURCE = "https://www.sfu.ca/outlines.html?"


def load(url: str, term: str, found: dict[str, dict], calendar: dict[str, dict] | None = None) -> tuple[Counter, list[str]]:
    counts: Counter = Counter()
    notes: list[str] = []
    code = term_code(term)
    with psycopg.connect(url, prepare_threshold=None) as db, db.cursor() as cur:
        cur.execute(
            """SELECT c.subject || ' ' || c.number, c.id, t.prerequisites, t.corequisites, r.status, r.rule
               FROM catalog.course_term t JOIN catalog.course c ON c.id = t.course_id
               LEFT JOIN catalog.course_rule r ON r.course_id = c.id AND r.effective_term = t.term
               WHERE t.term = %s AND t.units IS NOT NULL""", (code,))
        saved = {row[0]: row[1:] for row in cur.fetchall()}
        # Not offered this term, so there's no outline. The rule comes from this term's calendar instead.
        cur.execute(
            """SELECT c.subject || ' ' || c.number, c.id, r.status, r.rule FROM catalog.course c
               LEFT JOIN catalog.course_rule r ON r.course_id = c.id AND r.effective_term = %s
               WHERE c.subject || ' ' || c.number = ANY(%s)""", (code, [n for n, d in found.items() if d.get("from") == "calendar" and n not in saved]))
        for name, course, status, rule in cur.fetchall():
            if name in (calendar or {}):
                saved[name] = (course, calendar[name]["text"], "", status, rule)
        for name, draft in found.items():
            if draft.get("from") == "calendar" and name not in (calendar or {}):
                notes.append(f"{name}: the calendar's course list isn't saved. Run python -m pages {term} first, so skipped")
                continue
            if name not in saved:
                notes.append(f"{name}: not loaded for {term}, so skipped")
                continue
            course, before, along, status, rule = saved[name]
            # The database's wording is what the reviewer and students will see, so check against that.
            text = wording({"prerequisites": before, "corequisites": along})
            problems = check(name, text, draft)
            if problems:
                notes += [f"{name}: {p}, so skipped" for p in problems]
            elif rule == draft["rule"]:
                counts["same"] += 1
            elif status in ("reviewed", "published"):
                notes.append(f"{name}: already approved with a different rule, so left alone")
            else:
                cur.execute(
                    """INSERT INTO catalog.course_rule (course_id, effective_term, rule, source_text, source_url) VALUES (%s, %s, %s, %s, %s)
                       ON CONFLICT (course_id, effective_term) DO UPDATE SET rule = excluded.rule, source_text = excluded.source_text, source_url = excluded.source_url""",
                    (course, code, json.dumps(draft["rule"]), text, calendar[name]["url"] if draft.get("from") == "calendar" else SOURCE + f"{term}/{name.lower().replace(' ', '/')}"))
                counts["changed" if rule else "new"] += 1
    return counts, notes
