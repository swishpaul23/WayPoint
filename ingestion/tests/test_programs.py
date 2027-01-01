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


def test_a_list_kept_elsewhere_counts_only_for_its_own_section():
    text = "# T\n## Rule\nTwo courses from Table I\n## Tables\nAbout the tables.\n### Table I\n[CMPT 310 3] [CMPT 340 3]\n### Table II\n[CMPT 354 3]"
    d = {"code": "t", "name": "T", "kind": "major", "page": "t", "skipped": {"Tables": "An introduction.", "Tables > Table II": "Not used."},
         "wording": {"Rule": fingerprint("Two courses from Table I"), "Tables > Table I": fingerprint("[CMPT 310 3] [CMPT 340 3]")},
         "requirements": [{"key": "a", "label": "A", "kind": "courses", "section": "Rule", "also": ["Tables > Table I"], "uses_courses": False,
                           "rule": {"type": "courses_from", "min_courses": 2, "filter": {"courses": ["CMPT 310", "CMPT 340"]}}}]}
    assert check(d, text) == []
    assert "CMPT 999 is in “Tables > Table I”" in " ".join(check(d, text.replace("[CMPT 340 3]", "[CMPT 340 3] [CMPT 999 3]")))
    d["requirements"][0]["rule"]["filter"]["courses"].append("CMPT 354")
    assert "CMPT 354 is in the rule" in " ".join(check(d, text))
    html = page("2027/spring", {"t": d}, {"t": {"url": "https://x", "text": text}})
    assert "Two courses from Table I" in html and "[CMPT 340 3]" in html


def test_a_stand_in_must_be_named():
    d = draft()
    d["requirements"][1]["rule"]["of"].append({"type": "course", "course": "CMPT 128"})
    assert "CMPT 128 is in the rule" in " ".join(check(d, TEXT))
    d["requirements"][1]["stands_in"] = ["CMPT 128"]
    assert check(d, TEXT) == []


def test_a_course_or_gpa_in_a_sentence_counts_as_said():
    text = "# T\n## Lower\nA minimum GPA of 2.0 in\n[ECON 103 4]\n* ECON 113 with a minimum grade of B-"
    d = {"code": "t", "name": "T", "kind": "major", "page": "t", "skipped": {}, "wording": {"Lower": fingerprint(text.split("Lower\n")[1])}, "requirements": [
        {"key": "a", "label": "A", "kind": "courses", "section": "Lower", "uses_courses": False, "rule": {"type": "any", "of": [{"type": "course", "course": "ECON 103"}, {"type": "course", "course": "ECON 113"}]}},
        {"key": "b", "label": "B", "kind": "gpa", "section": "Lower", "uses_courses": False, "rule": {"type": "gpa", "min": 2.0}}]}
    assert check(d, text) == []
    d["requirements"][0]["rule"]["of"][1]["course"] = "ECON 115"
    assert "ECON 115 is in the rule" in " ".join(check(d, text))


def test_a_total_must_be_declared_and_a_left_out_section_stays_out():
    text = "# T\n## Upper\nAll of\n[BPK 305 3]\nand 21 units, and three more units\n### Stream\n[BPK 401 3]"
    d = {"code": "t", "name": "T", "kind": "major", "page": "t", "skipped": {"Upper > Stream": "It has its own draft."}, "wording": {"Upper": fingerprint("All of\n[BPK 305 3]\nand 21 units, and three more units")},
         "requirements": [{"key": "a", "label": "A", "kind": "units", "section": "Upper", "uses_courses": False, "rule": {"type": "all", "of": [{"type": "course", "course": "BPK 305"}, {"type": "courses_from", "min_units": 24, "filter": {"level_min": 300}}]}}]}
    assert check(d, text) == ["a: 24 is in the rule, not in the section"]
    d["requirements"][0]["sums"] = [24]
    assert check(d, text) == []
    d["skipped"] = {}
    assert "BPK 401 is in" in " ".join(check(d, text))


def test_credit_sentences_kept_under_another_course(catalog):
    catalog.execute("INSERT INTO catalog.course (subject, number, title, units) VALUES ('BPK', '105', 'x', 3), ('BPK', '205', 'x', 3)")
    page = {"url": "https://x", "sha256": "1", "no_credit": {}, "unread": [], "no_degree_units": [],
            "text": "# BPK\n### BPK 105 - A (3)\nBasics.\n### BPK 205 - B (3)\nMore. For students taking both of these courses, credit will only be given for BPK 205."}
    hand = {"BPK 105": [{"courses": ["BPK 205"], "any_order": True, "said_by": "BPK 205"}], "BPK 205": [{"courses": ["BPK 208"], "said_by": "BPK 208"}]}
    load(psycopg.conninfo.make_conninfo(ADMIN, user="course_loader", password="test"), "2027/spring", {}, {"courses-bpk": page}, hand)
    assert catalog.execute("SELECT blocked_by, only_if, source_text FROM catalog.course_exclusion").fetchall() == [
        ({"courses": ["BPK 205"], "any_order": True}, None, "For students taking both of these courses, credit will only be given for BPK 205.")]


def test_same_as_reads_the_other_terms_draft():
    assert drafts("2026/fall")["cmpt-bsc"] == drafts("2027/spring")["cmpt-bsc"]
    assert drafts("2024/fall")["cmpt-bsc"] != drafts("2027/spring")["cmpt-bsc"]


@pytest.mark.parametrize("term, codes", [("2027/spring", {"bus-major", "bus-minor", "psyc-minor", "crim-minor", "econ-minor", "cmns-minor", "kin-minor", "bphy-minor", "bisc-minor", "hsci-minor", "math-minor", "stat-minor", "pol-minor", "phil-minor", "engl-minor", "hist-minor", "soc-minor", "bus-finance", "cmpt-minor", "sfu-major", "cmpt-bsc", "cmpt-ba", "cmpt-bsc-ai", "cmpt-ba-theory", "psyc-ba", "crim-ba", "econ-ba", "econ-bsc", "econ-ba-data", "econ-ba-policy", "cmns-ba", "bphy-bsc", "kin-bsc", "kin-bsc-active", "bisc-bsc", "bisc-bsc-eec", "hsci-ba", "hsci-bsc", "hsci-bsc-virology"}),
                                         ("2026/fall", {"cmpt-bsc", "cmpt-ba", "bus-major", "bus-marketing"}), ("2026/summer", {"bus-major", "bus-strategy", "crim-ba", "econ-ba", "econ-ba-policy"}), ("2026/spring", {"bus-major"}),
                                         ("2025/fall", {"bus-major", "bus-finance", "cmns-ba"}), ("2024/fall", {"cmpt-bsc", "cmpt-ba", "bus-major"}), ("2024/spring", {"bus-finance"}), ("2023/fall", {"bus-major", "bus-minor", "psyc-minor", "crim-minor", "econ-minor", "cmns-minor", "kin-minor", "bphy-minor", "bisc-minor", "hsci-minor", "math-minor", "stat-minor", "pol-minor", "phil-minor", "engl-minor", "hist-minor", "soc-minor", "bus-hr", "psyc-ba", "crim-ba", "econ-ba", "cmns-ba"})])
def test_every_real_draft_can_be_said_and_stays_free_of_page_text(term, codes):
    found = drafts(term)
    assert codes <= set(found)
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


def test_a_course_named_beside_a_subject_is_checked_and_said():
    d = draft()
    d["requirements"][2]["rule"]["filter"] = {"subjects": ["CMPT"], "level_min": 300, "plus": ["CMPT 310", "CMPT 340"]}
    assert check(d, TEXT) == []
    assert say(d["requirements"][2]["rule"]) == "15 units, upper division CMPT, or CMPT 310, CMPT 340"
    d["requirements"][2]["rule"]["filter"]["plus"].append("IS 302")
    assert "IS 302 is in the rule" in " ".join(check(d, TEXT))
