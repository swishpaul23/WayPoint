"""Puts fetched courses into the catalog. Running it again changes nothing."""
from collections import Counter

import psycopg

from .shape import term_code

# More than this share of a department's saved courses gone at once looks like a bad fetch, not a timetable change.
MOST_DROPPED = 0.3


class Refused(Exception):
    pass


def load(url: str, departments: dict[str, dict]) -> Counter:
    counts: Counter = Counter()
    # All or nothing. Supabase's pooler can't keep prepared statements.
    with psycopg.connect(url, prepare_threshold=None) as db, db.cursor() as cur:
        for name, data in departments.items():
            counts += _department(cur, name.upper(), data)
    return counts


def _department(cur, subject: str, data: dict) -> Counter:
    term = term_code(data["term"])
    courses = data["courses"]
    counts = Counter(problems=sum("problem" in c for c in courses))
    known = [c for c in courses if c["details"]]

    cur.executemany(
        """INSERT INTO catalog.course (subject, number, title, units, designations) VALUES (%s, %s, %s, %s, %s)
           ON CONFLICT (subject, number) DO NOTHING""",
        [(subject, c["number"], c["title"], c["details"]["units"], c["details"]["designations"]) for c in known],
    )
    cur.execute("SELECT number, id FROM catalog.course WHERE subject = %s", (subject,))
    ids = dict(cur.fetchall())
    # A course with no units anywhere yet can't go in the catalog. It's counted, not made up.
    counts["waiting"] = sum(c["number"] not in ids for c in courses)
    offered = [c for c in courses if c["number"] in ids]

    cur.execute("SELECT count(*) FROM catalog.course_term t JOIN catalog.course c ON c.id = t.course_id WHERE t.term = %s AND c.subject = %s", (term, subject))
    before = cur.fetchone()[0]
    cur.execute(
        """DELETE FROM catalog.course_term t USING catalog.course c
           WHERE c.id = t.course_id AND c.subject = %s AND t.term = %s AND NOT c.number = ANY(%s)""",
        (subject, term, [c["number"] for c in courses]),
    )
    counts["dropped"] = cur.rowcount
    if cur.rowcount > 3 and cur.rowcount > before * MOST_DROPPED:
        raise Refused(f"{subject} {data['term']} would lose {cur.rowcount} of {before} courses. Fetch it again, and nothing was changed")

    cur.executemany(
        """INSERT INTO catalog.course_term AS t (course_id, term, title, units, designations, prerequisites, corequisites, sections, components, description)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (course_id, term) DO UPDATE SET title = excluded.title,
             sections = coalesce(excluded.sections, t.sections), units = coalesce(excluded.units, t.units),
             designations = coalesce(excluded.designations, t.designations),
             prerequisites = coalesce(excluded.prerequisites, t.prerequisites),
             corequisites = coalesce(excluded.corequisites, t.corequisites),
             components = coalesce(excluded.components, t.components), description = coalesce(excluded.description, t.description)""",
        [(ids[c["number"]], term, c["title"], *(c["details"][k] if c["details"] else None for k in ("units", "designations", "prerequisites", "corequisites")), c["sections"],
          c.get("components"), (c["details"] or {}).get("description") or None) for c in offered],
    )
    counts["offered"] = len(offered)

    # catalog.course holds the newest published facts, whatever order the terms are loaded in.
    cur.execute(
        """UPDATE catalog.course c SET title = n.title, units = n.units, designations = n.designations
           FROM (SELECT DISTINCT ON (course_id) course_id, title, units, designations FROM catalog.course_term
                 WHERE units IS NOT NULL ORDER BY course_id, term DESC) n
           WHERE n.course_id = c.id AND c.subject = %s
             AND (c.title, c.units, c.designations) IS DISTINCT FROM (n.title, n.units, n.designations)""",
        (subject,),
    )
    return counts
