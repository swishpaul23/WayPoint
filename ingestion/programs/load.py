"""Saves program drafts and no-credit rules. It can't approve anything, and it leaves approved ones alone."""
from __future__ import annotations  # macOS ships Python 3.9

import json
import re
from collections import Counter

import psycopg

from courses.shape import term_code
from pages.outline import sections

from .check import places


def load(url: str, term: str, found: dict[str, dict], pages: dict[str, dict], hand: dict[str, list]) -> tuple[Counter, list[str]]:
    counts: Counter = Counter()
    notes: list[str] = []
    code = term_code(term)
    # All or nothing.
    with psycopg.connect(url, prepare_threshold=None) as db, db.cursor() as cur:
        # Majors first, so a concentration can point to its own.
        for draft in sorted(found.values(), key=lambda d: "parent" in d):
            _program(cur, code, draft, pages[draft["page"]], counts, notes)
        for name, page in pages.items():
            if name.startswith("courses-"):
                _no_credit(cur, code, page, hand, counts)
                cur.execute("UPDATE catalog.course SET degree_units = false WHERE degree_units AND subject || ' ' || number = ANY(%s)", (page["no_degree_units"],))
                counts["no_degree_units"] += cur.rowcount
    return counts, notes


def _program(cur, term: int, draft: dict, page: dict, counts: Counter, notes: list[str]) -> None:
    cur.execute(
        """INSERT INTO catalog.program (code, name, kind, parent_id) VALUES (%s, %s, %s, (SELECT id FROM catalog.program WHERE code = %s))
           ON CONFLICT (code) DO UPDATE SET name = excluded.name, kind = excluded.kind, parent_id = excluded.parent_id RETURNING id""",
        (draft["code"], draft["name"], draft["kind"], draft.get("parent")))
    program = cur.fetchone()[0]
    cur.execute("SELECT id, status FROM catalog.program_version WHERE program_id = %s AND calendar_term = %s", (program, term))
    version = cur.fetchone()
    wanted = [(r["key"], r["label"], r["kind"], r.get("parent"), r["uses_courses"], r["rule"]) for r in draft["requirements"]]
    if version:
        cur.execute(
            """SELECT r.key, r.label, r.kind, p.key, r.uses_courses, r.rule FROM catalog.requirement r
               LEFT JOIN catalog.requirement p ON p.id = r.parent_id WHERE r.program_version_id = %s ORDER BY r.sort""", (version[0],))
        if cur.fetchall() == wanted:
            counts["same"] += 1
            return
        if version[1] != "draft":
            notes.append(f"{draft['code']}: already approved with different rules, so left alone")
            return
    cur.execute(
        """INSERT INTO catalog.source_page (url, calendar_term, sha256, content) VALUES (%s, %s, %s, %s)
           ON CONFLICT (url, calendar_term, sha256) DO UPDATE SET fetched_at = now() RETURNING id""", (page["url"], term, page["sha256"], page["text"]))
    source = cur.fetchone()[0]
    if version:
        cur.execute("UPDATE catalog.program_version SET source_page_id = %s, source_url = %s WHERE id = %s", (source, page["url"], version[0]))
        cur.execute("DELETE FROM catalog.requirement WHERE program_version_id = %s", (version[0],))
        id = version[0]
    else:
        cur.execute("INSERT INTO catalog.program_version (program_id, calendar_term, source_page_id, source_url) VALUES (%s, %s, %s, %s) RETURNING id", (program, term, source, page["url"]))
        id = cur.fetchone()[0]
    text = sections(page["text"])
    ids: dict[str, int] = {}
    for place, r in enumerate(draft["requirements"]):
        cur.execute(
            """INSERT INTO catalog.requirement (program_version_id, key, label, kind, parent_id, uses_courses, rule, source_text, sort)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
            (id, r["key"], r["label"], r["kind"], ids.get(r.get("parent")), r["uses_courses"], json.dumps(r["rule"]) if r["rule"] else None, "\n".join(text[s] for s in places(r)), place))
        ids[r["key"]] = cur.fetchone()[0]
    counts["changed" if version else "new"] += 1


def _split(blocker: dict) -> tuple[dict, str | None]:
    return {k: v for k, v in blocker.items() if k not in ("only_if", "said_by")}, blocker.get("only_if")


def _said(text: str, course: str) -> str:
    """What a course's entry says about credit, for sentences the reader doesn't look for."""
    entry = re.search(rf"^#+ {re.escape(course)} - .*\n((?:(?!#).*\n?)*)", text, re.M)
    return " ".join(s.strip() for s in re.findall(r"[^.]*(?:for credit|credit will only)[^.]*\.", entry[1])) if entry else ""


def _no_credit(cur, term: int, page: dict, hand: dict[str, list], counts: Counter) -> None:
    rows = [(course, r["blocked_by"], r.get("only_if"), r["source_text"]) for course, rules in page["no_credit"].items() for r in rules]
    for line in page["unread"]:
        course, sentence = line.split(": ", 1)
        if course in hand:
            rows += [(course, *_split(blocker), sentence) for blocker in hand[course] if "said_by" not in blocker]
        else:
            counts["unread"] += 1
    # Written under another course, like "credit will only be given for BPK 205" on BPK 205's own entry.
    for course, blockers in hand.items():
        for blocker in blockers:
            sentence = _said(page["text"], blocker["said_by"]) if "said_by" in blocker else ""
            if sentence:
                rows.append((course, *_split(blocker), sentence))
    for course, blocker, only_if, sentence in rows:
        cur.execute(
            """INSERT INTO catalog.course_exclusion (course_id, effective_term, blocked_by, only_if, source_text)
               SELECT id, %s, %s, %s, %s FROM catalog.course WHERE subject || ' ' || number = %s ON CONFLICT DO NOTHING""",
            (term, json.dumps(blocker), only_if, sentence, course))
        counts["no_credit"] += cur.rowcount
