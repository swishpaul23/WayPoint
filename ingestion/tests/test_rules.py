import copy
import json
import re

import psycopg
import pytest

from conftest import ADMIN
from rules.check import check, drafts, nodes
from rules.load import load
from rules.review import page
from rules.say import say
from rules.wording import calendar_wording, courses, fingerprint, grades, units, wording

TEXT = "BUS 254 and (BUS 232 or STAT 270), both with a minimum grade of C- and 45 units; OR data science majors admitted Fall 2022 onwards with BUS 254. Recommended: BUS 207."


def course(code, grade="C-", **more):
    return {"type": "course", "course": code, "min_grade": grade, **more}


def draft(text=TEXT):
    return {"wording": fingerprint(text), "rule": {"type": "any", "of": [
        {"type": "all", "of": [course("BUS 254"), {"type": "any", "of": [course("BUS 232"), course("STAT 270")]}, {"type": "units", "min": 45}]},
        {"type": "all", "of": [{"type": "program", "programs": ["data-science-major"], "name": "data science majors", "admitted_from": "2022-7"}, course("BUS 254")]},
        {"type": "note", "text": "Recommended: BUS 207"}]}}


def test_reads_courses_that_share_a_subject():
    assert courses("BUS 343, 336, 360W, all with C-; 60 units, admitted 2023") == {"BUS 343", "BUS 336", "BUS 360W"}
    assert courses("BUS 272, 360W, and either 374 or 381; MATH 232 or 240") == {"BUS 272", "BUS 360W", "BUS 374", "BUS 381", "MATH 232", "MATH 240"}


def test_reads_plain_grades_and_units_in_words():
    assert grades("MATH 150, with a minimum grade of C-; or MATH 157 with a grade of at least B.") == {"C-", "B"}
    assert grades("grade of B+ in MATH 100, or a CMPT course") == {"B+"}
    assert units("Completion of nine units, 60 units and 15 upper division CMPT units") == {9, 60, 15}


def test_reads_two_subjects_for_one_number_and_other_ways_to_write_units():
    assert courses("ECON (or BUEC) 333 and BUS (or BUEC) 232") == {"ECON 333", "BUEC 333", "BUS 232", "BUEC 232"}
    assert units("Six CMNS units, or 26 CMNS units; three units of ECON; minimum 30 units and no more than 80 units") == {6, 26, 3, 30, 80}


def test_the_older_code_and_its_writing_version_are_one_course():
    text = "PSYC 201 and 260."
    either = {"type": "any", "of": [{"type": "course", "course": "PSYC 201W"}, {"type": "course", "course": "PSYC 201"}]}
    both = lambda *of: {"wording": fingerprint(text), "rule": {"type": "all", "of": [*of, {"type": "course", "course": "PSYC 260"}]}}
    assert check("PSYC 362", text, both(either)) == []
    assert "PSYC 201 is in the wording" in " ".join(check("PSYC 362", text, both({"type": "course", "course": "PSYC 201W"})))


def test_says_who_can_see_a_limit_and_where_courses_were_taken():
    rule = {"type": "courses_from", "min_units": 15, "filter": {"subjects": ["PSYC"], "level_min": 300}, "at_sfu": True, "limits": [{"filter": {"courses": ["PSYC 493"]}, "max_units": 6}]}
    assert "taken at SFU. No more than 6 units from PSYC 493" in say(rule)
    assert "200 division CMNS" in say({"type": "courses_from", "min_courses": 7, "filter": {"subjects": ["CMNS"], "level_min": 200, "level_max": 299}})


CALENDAR = """# Computing Science Courses
### CMPT 340 - Biomedical Computing (3)
Imaging. Prerequisite: Completion of 60 units, all with a minimum grade of C-. Students with credit for CMPT 341 may not take this course for further credit. Quantitative.
### CMPT 419 - Special Topics (3)
Current topics.
### STAT 270 - Probability (3)
Basics. Prerequisite: or Corequisite: MATH 152. Quantitative."""


def test_reads_requisites_from_the_calendar():
    assert calendar_wording(CALENDAR) == {"CMPT 340": "Completion of 60 units, all with a minimum grade of C-.", "STAT 270": "or Corequisite: MATH 152."}


def test_accepts_a_draft_that_accounts_for_everything():
    assert check("BUS 312", TEXT, draft()) == []


@pytest.mark.parametrize("change, says", [
    (lambda r: r["of"][0]["of"].pop(0) and r["of"][1]["of"].pop(1), "BUS 254 is in the wording"),
    (lambda r: r["of"][0]["of"].append(course("BUS 999")), "BUS 999 is in the rule"),
    (lambda r: r["of"][0]["of"].append(course("BUS 254", "B+")), "B+ is in the rule"),
    (lambda r: r["of"][0]["of"].pop(2), "45 is in the wording"),
    (lambda r: r["of"][1]["of"][0].pop("admitted_from"), "2022-7 is in the wording"),
    (lambda r: r["of"].pop(1), "data science"),
    (lambda r: r["of"].pop(2), "recommendation"),
    (lambda r: r["of"][0]["of"].append(course("BUS 254", concurrent=True)), "co-requisite"),
    (lambda r: r["of"][1]["of"][0].update(programs=["made-up"]), "made-up is not in programs.json"),
])
def test_catches_what_was_dropped_or_invented(change, says):
    wrong = draft()
    change(wrong["rule"])
    assert says in " ".join(check("BUS 312", TEXT, wrong))


def test_stops_when_sfu_changes_the_wording():
    assert "changed the wording" in check("BUS 312", TEXT + " Edited.", draft())[0]


@pytest.mark.parametrize("term", ["2027/spring"])
def test_every_draft_can_be_said_in_plain_english(term):
    found = drafts(term)
    assert len(found) > 100
    for code, d in found.items():
        assert say(d["rule"])
        assert set(d) <= {"wording", "reading", "rule", "from", "stands_in"} and all("type" in n for n in nodes(d["rule"])), code


def test_review_page_escapes_and_lists_unclear_ones_first():
    odd = "MATH 151 </script><script>alert(1)</script>"
    clear, unclear = {"wording": "", "rule": course("MATH 151")}, {"wording": "", "rule": {"type": "manual", "reason": "</script>"}, "reading": "A guess"}
    html = page("2027/spring", {"A 1": clear, "B 2": unclear}, {"A 1": odd, "B 2": odd})
    assert "alert(1)</script>" not in html and html.count("</script>") == 2
    assert html.index('data-code="B 2"') < html.index('data-code="A 1"')
    assert not re.search(r"\{\{\w+\}\}", html)


# ---------- database ----------
def put(found, calendar=None):
    return load(psycopg.conninfo.make_conninfo(ADMIN, user="course_loader", password="test"), "2027/spring", found, calendar)


@pytest.fixture
def with_course(catalog):
    [(id,)] = catalog.execute("INSERT INTO catalog.course (subject, number, title, units) VALUES ('BUS', '312', 'Finance', 3) RETURNING id").fetchall()
    catalog.execute("INSERT INTO catalog.course_term VALUES (%s, 1271, 'Finance', 3, '{}', %s, '', 2)", (id, TEXT))
    return catalog


def test_loads_drafts_and_updates_them(with_course):
    assert put({"BUS 312": draft()})[0]["new"] == 1
    assert put({"BUS 312": draft()})[0]["same"] == 1
    changed = draft()
    changed["rule"]["of"].reverse()
    assert put({"BUS 312": changed})[0]["changed"] == 1
    assert with_course.execute("SELECT status, source_text, rule FROM catalog.course_rule").fetchall() == [("draft", TEXT, changed["rule"])]


def test_skips_a_wrong_draft_and_an_unknown_course(with_course):
    wrong = draft()
    wrong["rule"]["of"].pop(1)
    counts, notes = put({"BUS 312": wrong, "BUS 999": draft()})
    assert not +counts
    assert any("BUS 312" in n and "skipped" in n for n in notes) and "BUS 999: not loaded for 2027/spring, so skipped" in notes
    assert with_course.execute("SELECT count(*) FROM catalog.course_rule").fetchone() == (0,)


def test_leaves_an_approved_rule_alone(with_course):
    put({"BUS 312": draft()})
    with_course.execute("INSERT INTO student.app_user (auth_sub, email, name, role) VALUES ('00000000-0000-4000-8000-00000000000a', 'admin@example.com', 'A', 'admin') ON CONFLICT DO NOTHING")
    with_course.execute("UPDATE catalog.course_rule SET status = 'published', reviewed_by = (SELECT id FROM student.app_user WHERE role = 'admin' LIMIT 1)")
    changed = copy.deepcopy(draft())
    changed["rule"]["of"].reverse()
    counts, notes = put({"BUS 312": changed})
    assert not +counts and "left alone" in notes[0]
    assert json.dumps(with_course.execute("SELECT rule FROM catalog.course_rule").fetchone()[0], sort_keys=True) == json.dumps(draft()["rule"], sort_keys=True)


def test_loads_a_course_with_no_outline_from_the_calendar(catalog):
    catalog.execute("INSERT INTO catalog.course (subject, number, title, units) VALUES ('BUS', '312', 'Finance', 3)")
    found = {"BUS 312": {**draft(), "from": "calendar"}}
    counts, notes = put(found)
    assert not +counts and "isn't saved" in notes[0]
    said = {"BUS 312": {"text": TEXT, "url": "https://calendar"}}
    assert put(found, said)[0]["new"] == 1 and put(found, said)[0]["same"] == 1
    assert catalog.execute("SELECT status, effective_term, source_text, source_url FROM catalog.course_rule").fetchall() == [("draft", 1271, TEXT, "https://calendar")]
    assert "changed the wording" in " ".join(put({"BUS 312": {**found["BUS 312"], "rule": course("BUS 1")}}, {"BUS 312": {"text": TEXT + " New.", "url": "x"}})[1])


def test_a_level_is_not_a_course_and_credits_are_units():
    assert courses("60 units and two HSCI 200-level courses, or a 200-division course") == set()
    assert units("90 credits, BPK 201") == {90}


def test_bpk_can_ask_for_the_grade_its_program_page_gives():
    text = "BPK 201 and 205."
    rule = lambda grade: {"wording": fingerprint(text), "rule": {"type": "all", "of": [course("BPK 201", grade), course("BPK 205", grade)]}}
    assert check("BPK 402", text, rule("C-")) == []
    assert "B is in the rule" in " ".join(check("BPK 402", text, rule("B")))
    assert "C- is in the rule" in " ".join(check("BISC 402", text, rule("C-")))
