import copy

import psycopg
import pytest

from conftest import ADMIN
from programs.check import check, drafts, fingerprint
from programs.load import load
from programs.review import page
from rules.say import say

TEXT = "# Test Minor\n## Lower\nComplete one of\n[CMPT 120 3] [CMPT 130 3]\n## Upper\n15 units from\n[CMPT 310 3] [CMPT 340 3]\n## Admission\nApply."


def draft():
    return {"code": "test-minor", "name": "Test minor", "kind": "minor", "page": "test", "skipped": {"Admission": "Not a rule."},
            "wording": {"Lower": fingerprint("Complete one of\n[CMPT 120 3] [CMPT 130 3]"), "Upper": fingerprint("15 units from\n[CMPT 310 3] [CMPT 340 3]")},
            "requirements": [
                {"key": "s", "label": "Lower", "kind": "section", "section": "Lower", "uses_courses": True, "rule": None},
                {"key": "a", "label": "Intro", "kind": "courses", "section": "Lower", "parent": "s", "uses_courses": False, "rule": {"type": "any", "of": [{"type": "course", "course": "CMPT 120"}, {"type": "course", "course": "CMPT 130"}]}},
                {"key": "b", "label": "Upper", "kind": "units", "section": "Upper", "uses_courses": True, "rule": {"type": "courses_from", "min_units": 15, "filter": {"courses": ["CMPT 310", "CMPT 340"]}}}]}


def test_accepts_a_full_draft():
    assert check(draft(), TEXT) == []


@pytest.mark.parametrize("change, says", [
    (lambda d: d["requirements"][1]["rule"]["of"].pop(), "CMPT 130 is in “Lower”"),
    (lambda d: d["requirements"][2]["rule"]["filter"]["courses"].append("CMPT 999"), "CMPT 999 is in the rule"),
    (lambda d: d["requirements"][2]["rule"].update(min_units=12), "12 is in the rule"),
    (lambda d: d["requirements"].pop(), "nothing covers the section “Upper”"),
    (lambda d: d["skipped"].clear(), "nothing covers the section “Admission”"),
    (lambda d: d["requirements"].reverse(), "must come first"),
    (lambda d: d["wording"].update(Upper="old"), "SFU changed “Upper”"),
])
def test_catches_what_was_dropped_or_invented(change, says):
    wrong = draft()
    change(wrong)
    assert says in " ".join(check(wrong, TEXT))


def test_every_real_draft_can_be_said_and_stays_free_of_page_text():
    found = drafts("2027/spring")
    assert {"bus-major", "bus-finance", "cmpt-minor", "sfu-major"} <= set(found)
    for d in found.values():
        assert all(len(w) == 64 for w in d["wording"].values())
        assert all(say(r["rule"]) for r in d["requirements"] if r["rule"])


def test_a_filter_the_reviewer_would_not_see_stops_the_page():
    with pytest.raises(ValueError):
        say({"type": "courses_from", "min_courses": 1, "filter": {"level_max": 200}})


def test_review_page_shows_wording_and_reading():
    d = draft()
    d["requirements"][1]["reading"] = "A <b>guess</b>"
    html = page("2027/spring", {"test-minor": d}, {"test": {"url": "https://x", "text": TEXT}})
    assert "A &lt;b&gt;guess" in html and "[CMPT 120 3]" in html and "Judgment calls (1)" in html


# ---------- database ----------
PAGES = {"test": {"url": "https://x", "sha256": "a" * 64, "text": TEXT},
         "courses-cmpt": {"no_credit": {"CMPT 120": [{"blocked_by": {"courses": ["CMPT 130"]}, "source_text": "S."}], "CMPT 777": [{"blocked_by": {"courses": ["CMPT 1"]}, "source_text": "S."}]}, "unread": ["CMPT 120: Odd.", "CMPT 9: Odder."], "no_degree_units": ["CMPT 120"]}}


def put(found, hand={"CMPT 120": [{"subjects": ["CMPT"], "level_min": 200}]}):
    return load(psycopg.conninfo.make_conninfo(ADMIN, user="course_loader", password="test"), "2027/spring", found, PAGES, hand)


def test_loads_twice_changes_drafts_and_leaves_approved_ones(catalog):
    catalog.execute("INSERT INTO catalog.course (subject, number, title, units) VALUES ('CMPT', '120', 'Intro', 3)")
    counts, _ = put({"test-minor": draft()})
    assert (counts["new"], counts["no_credit"], counts["unread"], counts["no_degree_units"]) == (1, 2, 1, 1)
    counts, _ = put({"test-minor": draft()})
    assert (counts["same"], counts["no_credit"]) == (1, 0)
    assert catalog.execute("SELECT r.key, p.key FROM catalog.requirement r LEFT JOIN catalog.requirement p ON p.id = r.parent_id ORDER BY r.sort").fetchall() == [("s", None), ("a", "s"), ("b", None)]
    changed = copy.deepcopy(draft())
    changed["requirements"][2]["label"] = "New"
    assert put({"test-minor": changed})[0]["changed"] == 1
    catalog.execute("INSERT INTO student.app_user (auth_sub, email, name, role) VALUES ('00000000-0000-4000-8000-00000000000a', 'admin@example.com', 'A', 'admin') ON CONFLICT DO NOTHING")
    catalog.execute("UPDATE catalog.program_version SET status = 'published', reviewed_by = (SELECT id FROM student.app_user WHERE role = 'admin' LIMIT 1)")
    counts, notes = put({"test-minor": draft()})
    assert "left alone" in notes[0] and catalog.execute("SELECT label FROM catalog.requirement WHERE key = 'b'").fetchone() == ("New",)
